defmodule NicheNotesWeb.WidgetControllerTest do
  use NicheNotesWeb.ConnCase

  import NicheNotesWeb.ChannelCase, only: [edit!: 2]
  alias NicheNotes.Docs

  setup %{conn: conn} do
    me = NicheNotesWeb.ChannelCase.user!("me")
    other = NicheNotesWeb.ChannelCase.user!("other")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)

    edit!(note, fn doc ->
      Yex.Map.set(Yex.Doc.get_map(doc, "meta"), "title", "Groceries")
      milk = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from("milk")])
      item = Yex.XmlElementPrelim.new("taskItem", [milk], %{"checked" => true})

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", [item])
      )
    end)

    %{
      conn: Plug.Test.init_test_session(conn, %{user_id: me.id}),
      me: me,
      other: other,
      note: note
    }
  end

  defp read(token),
    do: build_conn() |> put_req_header("authorization", "Bearer " <> token) |> get("/api/widget")

  defp token(conn, note),
    do: json_response(get(conn, "/api/docs/#{note}/widget_token"), 200)["token"]

  test "a widget reads its note with the token the picker got", %{conn: conn, note: note} do
    assert %{
             "title" => "Groceries",
             "color" => "#" <> _,
             "ink" => ink,
             "rows" => [%{"line" => "milk", "text" => "milk", "depth" => 0, "checked" => true}]
           } = json_response(read(token(conn, note)), 200)

    assert ink in ["#FFFFFF", "#111111"]
  end

  test "a photo stays out of the widget, and its task keeps its text", %{conn: conn, note: note} do
    edit!(note, fn doc ->
      content = Yex.Doc.get_xml_fragment(doc, "content")
      eggs = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from("eggs")])
      item = Yex.XmlElementPrelim.new("taskItem", [eggs], %{"photo" => "b"})
      Yex.XmlFragment.push(content, Yex.XmlElementPrelim.new("photo", [], %{"photo" => "a"}))
      Yex.XmlFragment.push(content, Yex.XmlElementPrelim.new("taskList", [item]))
    end)

    assert [%{"line" => "milk"}, %{"line" => "eggs"}] =
             json_response(read(token(conn, note)), 200)["rows"]
  end

  test "a heading carries its level, and a blank line stays between lines but not at either end",
       %{
         conn: conn,
         note: note
       } do
    paragraph = fn text ->
      Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
    end

    edit!(note, fn doc ->
      content = Yex.Doc.get_xml_fragment(doc, "content")
      Yex.XmlFragment.insert(content, 0, paragraph.(""))

      Yex.XmlFragment.insert(
        content,
        1,
        Yex.XmlElementPrelim.new("heading", [Yex.XmlTextPrelim.from("Shop")], %{"level" => 2})
      )

      Yex.XmlFragment.push(content, paragraph.(""))
      Yex.XmlFragment.push(content, paragraph.("bread"))
      Yex.XmlFragment.push(content, paragraph.(""))
    end)

    assert [
             %{"line" => "Shop", "heading" => 2},
             %{"line" => "milk"},
             %{"line" => ""},
             %{"line" => "bread"}
           ] = json_response(read(token(conn, note)), 200)["rows"]
  end

  test "a note that hides its checked items leaves them out", %{conn: conn, note: note} do
    edit!(note, fn doc ->
      Yex.Map.set(Yex.Doc.get_map(doc, "meta"), "hideChecked", true)
      eggs = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from("eggs")])
      Yex.XmlFragment.push(Yex.Doc.get_xml_fragment(doc, "content"), eggs)
    end)

    assert [%{"line" => "eggs"}] = json_response(read(token(conn, note)), 200)["rows"]
  end

  test "a note that deletes its checked items leaves them out too", %{conn: conn, note: note} do
    edit!(note, fn doc -> Yex.Map.set(Yex.Doc.get_map(doc, "meta"), "deleteChecked", true) end)

    assert json_response(read(token(conn, note)), 200)["rows"] == []
  end

  test "a checked item stays while an item under it is unchecked, without its checked ones", %{
    conn: conn,
    note: note
  } do
    item = fn text, checked, nested ->
      paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
      Yex.XmlElementPrelim.new("taskItem", [paragraph | nested], %{"checked" => checked})
    end

    edit!(note, fn doc ->
      Yex.Map.set(Yex.Doc.get_map(doc, "meta"), "hideChecked", true)

      nested =
        Yex.XmlElementPrelim.new("taskList", [
          item.("socks", true, []),
          item.("charger", false, [])
        ])

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", [item.("trip", true, [nested])])
      )
    end)

    assert [
             %{"line" => "trip", "depth" => 0, "checked" => true},
             %{"line" => "charger", "depth" => 1, "checked" => false}
           ] = json_response(read(token(conn, note)), 200)["rows"]
  end

  test "a table row is one line, its cells apart", %{conn: conn, note: note} do
    cell = fn text ->
      Yex.XmlElementPrelim.new("tableCell", [
        Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
      ])
    end

    row = fn texts -> Yex.XmlElementPrelim.new("tableRow", Enum.map(texts, cell)) end

    edit!(note, fn doc ->
      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("table", [row.(["Dose", "Yield"]), row.(["18g", "36g"])])
      )
    end)

    assert [_milk, %{"line" => "Dose | Yield"}, %{"line" => "18g | 36g"}] =
             json_response(read(token(conn, note)), 200)["rows"]
  end

  test "repeated and empty lines carry their 0-based occurrence across trimmed blanks, tables and dividers",
       %{conn: conn, note: note} do
    paragraph = fn text ->
      Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
    end

    cell = fn text -> Yex.XmlElementPrelim.new("tableCell", [paragraph.(text)]) end
    row = fn texts -> Yex.XmlElementPrelim.new("tableRow", Enum.map(texts, cell)) end

    edit!(note, fn doc ->
      content = Yex.Doc.get_xml_fragment(doc, "content")
      Yex.XmlFragment.insert(content, 0, paragraph.(""))
      Yex.XmlFragment.push(content, paragraph.(""))
      Yex.XmlFragment.push(content, paragraph.("milk"))
      Yex.XmlFragment.push(content, Yex.XmlElementPrelim.new("table", [row.(["", "milk"])]))
      Yex.XmlFragment.push(content, Yex.XmlElementPrelim.new("horizontalRule", []))

      Yex.XmlFragment.push(
        content,
        Yex.XmlElementPrelim.new("taskList", [
          Yex.XmlElementPrelim.new("taskItem", [paragraph.("")], %{"checked" => false})
        ])
      )

      Yex.XmlFragment.push(content, paragraph.("milk"))
      Yex.XmlFragment.push(content, paragraph.(""))
    end)

    assert json_response(read(token(conn, note)), 200)["rows"] == [
             %{"line" => "milk", "text" => "milk", "depth" => 0, "checked" => true},
             %{"line" => "", "text" => "", "depth" => 0, "at" => 1},
             %{"line" => "milk", "text" => "milk", "depth" => 0, "at" => 1},
             %{"line" => " | milk", "text" => " | milk", "depth" => 0},
             %{"line" => "", "depth" => 0},
             %{"line" => "", "text" => "", "depth" => 0, "checked" => false, "at" => 3},
             %{"line" => "milk", "text" => "milk", "depth" => 0, "at" => 3}
           ]
  end

  test "hidden checked items still count toward a later matching line's occurrence", %{
    conn: conn,
    note: note
  } do
    task = fn text, checked ->
      paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
      Yex.XmlElementPrelim.new("taskItem", [paragraph], %{"checked" => checked})
    end

    edit!(note, fn doc ->
      Yex.Map.set(Yex.Doc.get_map(doc, "meta"), "hideChecked", true)

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", [
          task.("", true),
          task.("milk", false),
          task.("", false),
          task.("eggs", false)
        ])
      )
    end)

    assert json_response(read(token(conn, note)), 200)["rows"] == [
             %{"line" => "milk", "text" => "milk", "depth" => 0, "checked" => false, "at" => 1},
             %{"line" => "", "text" => "", "depth" => 0, "checked" => false, "at" => 1},
             %{"line" => "eggs", "text" => "eggs", "depth" => 0, "checked" => false}
           ]
  end

  test "a widget wears the color its user's app gives the note", %{conn: conn, me: me, note: note} do
    {:ok, _} = Docs.open(me.id, me.id)

    set = fn key, value ->
      edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "nodes"), key, value))
    end

    colors = fn id -> Map.take(json_response(read(token(conn, id)), 200), ["color", "ink"]) end

    # An empty tree falls back to coral.
    assert colors.(me.id) == %{"color" => "#FF4F3B", "ink" => "#FFFFFF"}

    # The app gives this id Sky when no color is picked.
    unpicked = "7d3c2a1e-9f4b-4c8d-a6e5-0b1f2c3d4e5f"
    {:ok, _} = Docs.open(unpicked, me.id)
    assert colors.(unpicked) == %{"color" => "#6CC6FF", "ink" => "#111111"}

    # The tree widget wears its top note's color.
    set.(unpicked, %{"parent" => nil, "order" => 2})
    set.(note, %{"parent" => nil, "order" => 1, "color" => "#FFD23F"})
    assert colors.(note) == %{"color" => "#FFD23F", "ink" => "#111111"}
    assert colors.(me.id) == %{"color" => "#6CC6FF", "ink" => "#111111"}

    set.(note, %{"parent" => nil, "order" => 1, "pinned" => true, "color" => "#FFD23F"})
    assert colors.(me.id) == %{"color" => "#FFD23F", "ink" => "#111111"}
  end

  test "every widget carries the look its user picked", %{conn: conn, me: me, note: note} do
    start_supervised!(NicheNotes.Reminders)
    {:ok, _} = Docs.open(me.id, me.id)
    due = fn -> json_response(get(conn, "/api/widget/due?today=2026-11-21"), 200)["look"] end

    assert json_response(read(token(conn, note)), 200)["look"] == nil
    assert due.() == nil

    edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "settings"), "look", "retro"))

    assert json_response(read(token(conn, note)), 200)["look"] == "retro"
    assert due.() == "retro"
  end

  test "a widget carries the user's Organic plant unless hidden", %{
    conn: conn,
    me: me,
    note: note
  } do
    {:ok, _} = Docs.open(me.id, me.id)
    plant = fn -> json_response(read(token(conn, note)), 200)["plant"] end

    set = fn key, value ->
      edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "settings"), key, value))
    end

    assert plant.() == nil
    set.("look", "retro")
    assert plant.() == nil

    set.("look", "organic")
    assert plant.() == "pea-sprout"

    set.("plant:phone", %{"steps" => 120, "tick" => 1})
    set.("plant:server", %{"steps" => 40, "tick" => 2})
    assert plant.() == "redwood-bloom"

    set.("plantShows", "hide")
    assert plant.() == nil
  end

  test "the user's own tree reads as their notes, the way their tree draws them", %{
    conn: conn,
    me: me,
    other: other
  } do
    {:ok, _} = Docs.open(me.id, me.id)

    note = fn title, owner, meta ->
      id = Ecto.UUID.generate()
      {:ok, _} = Docs.open(id, owner.id)

      edit!(id, fn doc ->
        for {k, v} <- [{"title", title} | meta],
            do: Yex.Map.set(Yex.Doc.get_map(doc, "meta"), k, v)
      end)

      id
    end

    place = fn id, node -> edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "nodes"), id, node)) end

    [old, new, pinned, kid, folded, hidden, kept] =
      for t <- ~w(Old New Pinned Kid Folded Hidden Kept), do: note.(t, me, [])

    place.(old, %{"parent" => nil, "order" => 1})
    place.(new, %{"parent" => nil, "order" => 3})
    place.(pinned, %{"parent" => nil, "order" => 0, "pinned" => true})
    place.(kid, %{"parent" => new, "order" => 1})
    place.(folded, %{"parent" => old, "order" => 1, "collapsed" => true})
    place.(hidden, %{"parent" => folded, "order" => 1})
    place.(kept, %{"parent" => folded, "order" => 0, "pinned" => true})
    place.(note.("Deleted", me, [{"deleted", true}]), %{"parent" => nil, "order" => 4})
    place.(note.("Theirs", other, []), %{"parent" => nil, "order" => 5})

    left = note.("Left", other, [])
    {:ok, _} = Docs.share(left, other.id, me.id)
    place.(left, %{"parent" => nil, "order" => 6, "leftAt" => 1})

    assert %{"title" => "Notes", "rows" => rows} = json_response(read(token(conn, me.id)), 200)

    assert rows == [
             %{"line" => "Pinned", "depth" => 0, "note" => pinned},
             %{"line" => "New", "depth" => 0, "note" => new},
             %{"line" => "Kid", "depth" => 1, "note" => kid},
             %{"line" => "Old", "depth" => 0, "note" => old},
             %{"line" => "Folded", "depth" => 1, "note" => folded},
             %{"line" => "Kept", "depth" => 2, "note" => kept}
           ]
  end

  test "a token stops reading once the note is unshared or in the trash", %{
    conn: conn,
    me: me,
    other: other,
    note: note
  } do
    {:ok, _} = Docs.share(note, me.id, other.id)
    as_other = Plug.Test.init_test_session(build_conn(), %{user_id: other.id})
    theirs = token(as_other, note)
    mine = token(conn, note)
    assert json_response(read(theirs), 200)

    {:ok, _} = Docs.unshare(note, me.id, other.id)
    assert json_response(read(theirs), 404)
    assert json_response(read(mine), 200)

    edit!(note, &Yex.Map.set(Yex.Doc.get_map(&1, "meta"), "deleted", true))
    assert json_response(read(mine), 404)
  end

  test "only someone who can open the note gets a token, and the widget takes no other", %{
    me: me,
    other: other,
    note: note
  } do
    as_other = Plug.Test.init_test_session(build_conn(), %{user_id: other.id})
    assert json_response(get(as_other, "/api/docs/#{note}/widget_token"), 403)

    assert json_response(get(build_conn(), "/api/widget"), 401)
    assert json_response(read("forged"), 401)
    assert json_response(read(NicheNotesWeb.UserSocket.token(@endpoint, me.id)), 401)
  end

  test "a Due widget reads every open dated line with the app's sign-in, the earliest first", %{
    conn: conn,
    me: me,
    other: other,
    note: groceries
  } do
    start_supervised!(NicheNotes.Reminders)
    {:ok, _} = Docs.open(me.id, me.id)

    # An empty due list falls back to coral.
    assert %{"color" => "#FF4F3B", "ink" => "#FFFFFF", "rows" => []} =
             json_response(get(conn, "/api/widget/due?today=2026-11-21"), 200)

    dated = fn id, title, lines ->
      edit!(id, fn doc ->
        Yex.Map.set(Yex.Doc.get_map(doc, "meta"), "title", title)

        items =
          for {text, attrs} <- lines do
            paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
            Yex.XmlElementPrelim.new("taskItem", [paragraph], Map.put(attrs, "checked", false))
          end

        Yex.XmlFragment.push(
          Yex.Doc.get_xml_fragment(doc, "content"),
          Yex.XmlElementPrelim.new("taskList", items)
        )
      end)
    end

    dated.(groceries, "Groceries", [
      # Assigned to someone who isn't on the note, so it is everyone's.
      {"eggs", %{"due" => "2026-11-22T09:00", "assignee" => other.id}},
      {String.duplicate("a", 250), %{"due" => "2026-11-20"}},
      {"no date", %{}}
    ])

    edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "nodes"), groceries, %{"color" => "#FFD23F"}))

    # The app gives this id Sky when no color is picked.
    house = "7d3c2a1e-9f4b-4c8d-a6e5-0b1f2c3d4e5f"
    {:ok, _} = Docs.open(house, other.id)
    {:ok, _} = Docs.share(house, other.id, me.id)

    dated.(house, "House", [
      {"bins", %{"due" => "2026-11-18", "repeat" => "FREQ=WEEKLY"}},
      {"theirs to do", %{"due" => "2026-11-18", "assignee" => other.id}}
    ])

    left = Ecto.UUID.generate()
    {:ok, _} = Docs.open(left, other.id)
    {:ok, _} = Docs.share(left, other.id, me.id)
    dated.(left, "Left", [{"gone", %{"due" => "2026-11-19"}}])
    edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "nodes"), left, %{"leftAt" => 1}))

    theirs = Ecto.UUID.generate()
    {:ok, _} = Docs.open(theirs, other.id)
    dated.(theirs, "Theirs", [{"not mine", %{"due" => "2026-11-19"}}])

    assert json_response(get(conn, "/api/widget/due?today=2026-11-21"), 200) == %{
             "color" => "#6CC6FF",
             "ink" => "#111111",
             "look" => nil,
             "plant" => nil,
             "collapsed" => [],
             "rows" => [
               %{
                 "note" => house,
                 "title" => "House",
                 "text" => "bins",
                 "due" => "2026-11-18",
                 "next" => "2026-11-25"
               },
               %{
                 "note" => groceries,
                 "title" => "Groceries",
                 "text" => String.duplicate("a", 200),
                 "due" => "2026-11-20",
                 "next" => nil
               },
               %{
                 "note" => groceries,
                 "title" => "Groceries",
                 "text" => "eggs",
                 "due" => "2026-11-22T09:00",
                 "next" => nil
               }
             ]
           }

    # Picking a color for the top due note updates the Due widget's color.
    edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "nodes"), house, %{"color" => "#1A9E5C"}))

    assert %{"color" => "#1A9E5C", "ink" => "#FFFFFF"} =
             json_response(get(conn, "/api/widget/due?today=2026-11-21"), 200)

    assert json_response(get(build_conn(), "/api/widget/due?today=2026-11-21"), 401)
  end

  test "a Due widget gives nil next on a repeating line's final occurrence", %{
    conn: conn,
    me: me,
    note: note
  } do
    start_supervised!(NicheNotes.Reminders)
    {:ok, _} = Docs.open(me.id, me.id)

    edit!(note, fn doc ->
      items =
        for {text, repeat} <- [
              {"more left", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;UNTIL=20261122"},
              {"last day", "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;UNTIL=20261121"}
            ] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
          attrs = %{"checked" => false, "due" => "2026-11-21", "repeat" => repeat}
          Yex.XmlElementPrelim.new("taskItem", [paragraph], attrs)
        end

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", items)
      )
    end)

    rows = json_response(get(conn, "/api/widget/due?today=2026-11-21"), 200)["rows"]

    assert Map.new(rows, &{&1["text"], &1["next"]}) == %{
             "more left" => "2026-11-22",
             "last day" => nil
           }
  end

  test "Due rows carry their occurrence among the note's lines, so a repeated text opens its own line",
       %{
         conn: conn,
         me: me,
         note: note
       } do
    start_supervised!(NicheNotes.Reminders)
    {:ok, _} = Docs.open(me.id, me.id)

    edit!(note, fn doc ->
      content = Yex.Doc.get_xml_fragment(doc, "content")

      paragraph = fn text ->
        Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
      end

      Yex.XmlFragment.push(content, paragraph.("milk"))

      items =
        for due <- ["2026-11-22", "2026-11-23"] do
          Yex.XmlElementPrelim.new("taskItem", [paragraph.("milk")], %{
            "checked" => false,
            "due" => due
          })
        end

      Yex.XmlFragment.push(content, Yex.XmlElementPrelim.new("taskList", items))
    end)

    rows = json_response(get(conn, "/api/widget/due?today=2026-11-21"), 200)["rows"]
    # The note's checked "milk" and the plain one come first.
    assert Enum.map(rows, &{&1["due"], &1["at"]}) == [{"2026-11-22", 2}, {"2026-11-23", 3}]
  end

  test "a Due widget folds a section in the setting the app folds Due by", %{conn: conn, me: me} do
    start_supervised!(NicheNotes.Reminders)
    {:ok, _} = Docs.open(me.id, me.id)
    edit!(me.id, &Yex.Map.set(Yex.Doc.get_map(&1, "settings"), "dueCollapsed", ["Later"]))
    NicheNotesWeb.Endpoint.subscribe("doc:#{me.id}")

    fold = fn section, collapsed ->
      patch(conn, "/api/widget/due", %{section: section, collapsed: collapsed}) |> response(204)
      json_response(get(conn, "/api/widget/due?today=2026-11-21"), 200)["collapsed"]
    end

    assert fold.("Today", true) == ["Later", "Today"]
    assert_receive %Phoenix.Socket.Broadcast{event: "update"}
    assert fold.("Today", true) == ["Later", "Today"]
    assert fold.("Later", false) == ["Today"]
  end
end
