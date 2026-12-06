defmodule NicheNotesWeb.LineControllerTest do
  use NicheNotesWeb.ConnCase

  import NicheNotesWeb.ChannelCase, only: [user!: 1, edit!: 2]
  alias NicheNotes.Docs

  test "an alert's buttons tick its line or move its date, and apps with the note open get the change",
       %{conn: conn} do
    me = user!("me")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)

    edit!(note, fn doc ->
      items =
        for text <- ["Pay rent", "Call the plumber"] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])

          Yex.XmlElementPrelim.new("taskItem", [paragraph], %{
            "checked" => false,
            "due" => "2026-11-14"
          })
        end

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", items)
      )
    end)

    NicheNotesWeb.Endpoint.subscribe("doc:#{note}")
    conn = Plug.Test.init_test_session(conn, %{user_id: me.id})
    line = "/api/docs/#{note}/line"

    assert response(patch(conn, line, %{due: "2026-11-14", text: "Pay rent", checked: true}), 204)
    assert_receive %Phoenix.Socket.Broadcast{event: "update"}

    assert response(
             patch(conn, line, %{
               due: "2026-11-14",
               text: "Call the plumber",
               move_to: "2026-11-14T15:30"
             }),
             204
           )

    assert {_title, [%{text: "Call the plumber", due: "2026-11-14T15:30"}]} =
             Docs.dated_lines(note)

    # A line that changed since the alert, and someone else's note, are left alone.
    assert response(patch(conn, line, %{due: "2026-11-14", text: "Pay rent", checked: true}), 404)
    stranger = Plug.Test.init_test_session(build_conn(), %{user_id: user!("other").id})

    assert response(
             patch(stranger, line, %{
               due: "2026-11-14T15:30",
               text: "Call the plumber",
               checked: true
             }),
             404
           )
  end

  test "a line done from an alert grows the plant under plant:server, and Snooze doesn't", %{
    conn: conn
  } do
    me = user!("me")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)

    edit!(note, fn doc ->
      items =
        for {text, repeat} <- [{"Pay rent", nil}, {"Water plants", "FREQ=DAILY"}, {"Call", nil}] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
          attrs = %{"checked" => false, "due" => "2026-11-14"}

          Yex.XmlElementPrelim.new(
            "taskItem",
            [paragraph],
            if(repeat, do: Map.put(attrs, "repeat", repeat), else: attrs)
          )
        end

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", items)
      )
    end)

    conn = Plug.Test.init_test_session(conn, %{user_id: me.id})
    line = "/api/docs/#{note}/line"

    plant = fn ->
      Yex.Doc.get_map(person(me.id), "settings") |> Yex.Map.to_map() |> Map.get("plant:server")
    end

    NicheNotesWeb.Endpoint.subscribe("doc:#{me.id}")

    # Snooze moves the line and counts nothing, and on a repeating line it leaves the date for the next alert.
    patch(conn, line, %{due: "2026-11-14", text: "Call", move_to: "2026-11-15"}) |> response(204)

    patch(conn, line, %{due: "2026-11-14", text: "Water plants", move_to: "2026-11-14T15:00"})
    |> response(204)

    assert plant.() == nil
    refute_receive %Phoenix.Socket.Broadcast{}

    assert {_title,
            [
              _,
              %{text: "Water plants", due: "2026-11-14", snooze: {~D[2026-11-14], ~T[15:00:00]}},
              _
            ]} =
             Docs.dated_lines(note)

    # Yex reads numbers back as floats.
    # A tick after a quiet time is 3 steps, and a second one within 10 minutes adds 1.
    patch(conn, line, %{due: "2026-11-14", text: "Pay rent", checked: true}) |> response(204)
    assert %{"steps" => 3.0, "tick" => tick} = plant.()
    assert_receive %Phoenix.Socket.Broadcast{topic: topic, event: "update"}
    assert topic == "doc:#{me.id}"
    assert_in_delta tick, System.system_time(:millisecond), 5_000

    patch(conn, line, %{
      due: "2026-11-14",
      text: "Water plants",
      move_to: "2026-11-15",
      done: true
    })
    |> response(204)

    assert %{"steps" => 4.0} = plant.()

    # The app's own tick, 11 hours ago on another device, makes the next one worth 2.
    edit!(me.id, fn doc ->
      ago = System.system_time(:millisecond) - 11 * 3_600_000

      Yex.Map.set(Yex.Doc.get_map(doc, "settings"), "plant:phone", %{
        "steps" => 5,
        "tick" => ago,
        "water" => 0
      })

      Yex.Map.set(Yex.Doc.get_map(doc, "settings"), "plant:server", %{"steps" => 4, "tick" => ago})
    end)

    patch(conn, line, %{due: "2026-11-15", text: "Call", checked: true}) |> response(204)
    assert %{"steps" => 6.0} = plant.()
  end

  defp person(id) do
    doc = Yex.Doc.new()
    {rows, _} = Docs.updates_since(id, 0)
    for {_, update} <- rows, do: :ok = Yex.apply_update(doc, update)
    doc
  end
end
