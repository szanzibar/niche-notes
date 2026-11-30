defmodule NicheNotes.RemindersTest do
  use NicheNotes.DataCase

  import NicheNotesWeb.ChannelCase, only: [user!: 1, edit!: 2]
  alias NicheNotes.{Docs, Push, Reminders}

  test "a dated line alerts everyone on its note at its time, or 9:00 without one, in each device's time zone" do
    me = user!("me")
    other = user!("other")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)
    {:ok, _} = Docs.share(note, me.id, other.id)

    for {user, place, zone} <- [
          {me, "denver", "America/Denver"},
          {other, "amsterdam", "Europe/Amsterdam"}
        ] do
      {public, _} = :crypto.generate_key(:ecdh, :prime256v1)

      keys = %{
        "p256dh" => Base.url_encode64(public, padding: false),
        "auth" => Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false)
      }

      {:ok, _} =
        Push.subscribe(
          user.id,
          %{"endpoint" => "https://push.example/#{place}", "keys" => keys},
          zone
        )
    end

    item = fn text, attrs ->
      paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
      Yex.XmlElementPrelim.new("taskItem", [paragraph], attrs)
    end

    edit!(note, fn doc ->
      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", [
          item.("Pay rent", %{"checked" => false, "due" => "2026-11-14"}),
          item.("Call the plumber", %{"checked" => false, "due" => "2026-11-14T15:30"}),
          item.("Paid already", %{"checked" => true, "due" => "2026-11-14"}),
          item.("Garbled", %{"checked" => false, "due" => "soon"})
        ])
      )
    end)

    test = self()

    Req.Test.stub(Push, fn conn ->
      send(test, {:push, conn.request_path})
      Plug.Conn.send_resp(conn, 201, "")
    end)

    # 9:00 in Amsterdam is 8:00 UTC.
    state =
      Reminders.pass(
        %{notes: %{}, seen: 0, at: ~U[2026-11-14 07:00:00Z]},
        ~U[2026-11-14 08:30:00Z]
      )

    assert_received {:push, "/amsterdam"}
    refute_received {:push, _}

    # 15:30 in Amsterdam is 14:30 UTC, and 9:00 in Denver is 16:00 UTC.
    state = Reminders.pass(state, ~U[2026-11-14 16:30:00Z])
    assert_received {:push, "/amsterdam"}
    assert_received {:push, "/denver"}
    refute_received {:push, _}

    # 15:30 in Denver is 22:30 UTC.
    Reminders.pass(state, ~U[2026-11-14 23:00:00Z])
    assert_received {:push, "/denver"}
    refute_received {:push, _}
  end

  test "a repeating line alerts on each of its days until it's ticked, so one missed day doesn't silence the next" do
    me = user!("me")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)
    {public, _} = :crypto.generate_key(:ecdh, :prime256v1)

    keys = %{
      "p256dh" => Base.url_encode64(public, padding: false),
      "auth" => Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false)
    }

    {:ok, _} =
      Push.subscribe(
        me.id,
        %{"endpoint" => "https://push.example/phone", "keys" => keys},
        "Europe/Amsterdam"
      )

    edit!(note, fn doc ->
      items =
        for {text, repeat} <- [
              {"Vitamins", "FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA"},
              {"Bins", "FREQ=WEEKLY;BYDAY=MO"}
            ] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
          attrs = %{"checked" => false, "due" => "2026-11-16T09:00", "repeat" => repeat}
          Yex.XmlElementPrelim.new("taskItem", [paragraph], attrs)
        end

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", items)
      )
    end)

    test = self()

    Req.Test.stub(Push, fn conn ->
      send(test, :push)
      Plug.Conn.send_resp(conn, 201, "")
    end)

    # A desktop app, whose alerts arrive as they are, in the clear.
    :ok = Push.listen(me.id, "Europe/Amsterdam")

    # Monday at 9:00 in Amsterdam, 8:00 UTC, both lines come due and nobody ticks them.
    state =
      Reminders.pass(
        %{notes: %{}, seen: 0, at: ~U[2026-11-16 07:00:00Z]},
        ~U[2026-11-16 08:30:00Z]
      )

    assert_received :push
    assert_received :push
    refute_received :push
    assert_received {:alert, %{text: "Vitamins", next: "2026-11-17T09:00"}}
    assert_received {:alert, %{text: "Bins", next: "2026-11-23T09:00"}}

    # Tuesday only the daily line comes round again.
    Reminders.pass(%{state | at: ~U[2026-11-17 07:00:00Z]}, ~U[2026-11-17 08:30:00Z])
    assert_received :push
    refute_received :push
  end

  test "a line assigned to someone on its note alerts only them, and everyone again once they're off it" do
    me = user!("me")
    other = user!("other")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)
    {:ok, _} = Docs.share(note, me.id, other.id)

    for {user, place} <- [{me, "mine"}, {other, "theirs"}] do
      {public, _} = :crypto.generate_key(:ecdh, :prime256v1)

      keys = %{
        "p256dh" => Base.url_encode64(public, padding: false),
        "auth" => Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false)
      }

      {:ok, _} =
        Push.subscribe(
          user.id,
          %{"endpoint" => "https://push.example/#{place}", "keys" => keys},
          "Europe/Amsterdam"
        )
    end

    edit!(note, fn doc ->
      paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from("Pay rent")])
      attrs = %{"checked" => false, "due" => "2026-11-14", "assignee" => other.id}

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", [
          Yex.XmlElementPrelim.new("taskItem", [paragraph], attrs)
        ])
      )
    end)

    test = self()

    Req.Test.stub(Push, fn conn ->
      send(test, {:push, conn.request_path})
      Plug.Conn.send_resp(conn, 201, "")
    end)

    # 9:00 in Amsterdam is 8:00 UTC.
    state = %{notes: %{}, seen: 0, at: ~U[2026-11-14 07:00:00Z]}
    state = Reminders.pass(state, ~U[2026-11-14 08:30:00Z])
    assert_received {:push, "/theirs"}
    refute_received {:push, _}

    {:ok, _} = Docs.unshare(note, me.id, other.id)
    Reminders.pass(%{state | at: ~U[2026-11-14 07:00:00Z]}, ~U[2026-11-14 08:30:00Z])
    assert_received {:push, "/mine"}
    refute_received {:push, _}
  end

  test "assigning someone a task alerts them once, saying who assigned which task in which note" do
    me = user!("me")
    other = user!("other")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)
    {:ok, _} = Docs.share(note, me.id, other.id)

    edit!(note, fn doc ->
      Yex.Map.set(Yex.Doc.get_map(doc, "meta"), "title", "Groceries")

      items =
        for {text, attrs} <- [
              {"Buy milk", %{"assignee" => other.id, "assignedBy" => me.id}},
              {"Call mum", %{"assignee" => me.id}}
            ] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
          Yex.XmlElementPrelim.new("taskItem", [paragraph], Map.put(attrs, "checked", false))
        end

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", items)
      )
    end)

    # Desktop apps, whose alerts arrive as they are, in the clear.
    :ok = Push.listen(me.id, "Europe/Amsterdam")
    :ok = Push.listen(other.id, "Europe/Amsterdam")
    NicheNotesWeb.Endpoint.subscribe("doc:#{note}")

    state =
      Reminders.pass(
        %{notes: %{}, seen: 0, at: ~U[2026-11-14 07:00:00Z]},
        ~U[2026-11-14 08:30:00Z]
      )

    assert_received {:alert,
                     %{
                       title: "me assigned you a task in Groceries",
                       body: "Buy milk",
                       text: "Buy milk",
                       note: ^note
                     }}

    refute_received {:alert, _}
    assert_received %Phoenix.Socket.Broadcast{event: "update"}

    Reminders.pass(state, ~U[2026-11-14 08:31:00Z])
    refute_received {:alert, _}
    assert Docs.take_assignments(note) == []
  end

  test "the server reads repeat rules the way the app does" do
    # The app's own cases in dates.spec.ts, from Monday 16 November 2026: the rule's first day after today, or
    # after the line's date when that is later.
    next = fn due, rule, today -> Reminders.next(rule, Date.from_iso8601!(due), today) end

    today = ~D[2026-11-16]
    assert next.("2026-11-16", "FREQ=WEEKLY;BYDAY=MO,TH", today) == ~D[2026-11-19]
    assert next.("2026-11-15", "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", today) == ~D[2026-11-29]
    assert next.("2026-11-01", "FREQ=MONTHLY;BYDAY=1SU,3SU", ~D[2026-11-01]) == ~D[2026-11-15]
    assert next.("2026-11-15", "FREQ=MONTHLY;BYDAY=1SU,3SU", today) == ~D[2026-12-06]
    assert next.("2026-11-29", "FREQ=MONTHLY;BYDAY=-1SU", ~D[2026-11-29]) == ~D[2026-12-27]
    assert next.("2026-10-31", "FREQ=MONTHLY;BYMONTHDAY=31", today) == ~D[2026-12-31]
    assert next.("2026-11-14", "FREQ=YEARLY", today) == ~D[2027-11-14]
    assert next.("2026-11-10", "FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA", today) == ~D[2026-11-17]
    assert next.("2026-11-16", "FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20261119", today) == ~D[2026-11-19]
    assert next.("2026-11-16", "FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20261118", today) == nil

    assert next.(
             "2026-11-17",
             "FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA;UNTIL=20261117",
             ~D[2026-11-17]
           ) == nil
  end

  test "a repeating line with an end date stops alerting after it and sends nil next on its last day" do
    me = user!("me")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)

    edit!(note, fn doc ->
      items =
        for {text, repeat} <- [
              {"Antibiotics", "FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA;UNTIL=20261117"},
              {"Bad until", "FREQ=WEEKLY;BYDAY=MO;UNTIL=20260230"}
            ] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
          attrs = %{"checked" => false, "due" => "2026-11-16T09:00", "repeat" => repeat}
          Yex.XmlElementPrelim.new("taskItem", [paragraph], attrs)
        end

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", items)
      )
    end)

    :ok = Push.listen(me.id, "Europe/Amsterdam")

    # Monday 9:00 in Amsterdam (8:00 UTC): Antibiotics has Tuesday left; Bad until's repeat was dropped.
    state =
      Reminders.pass(
        %{notes: %{}, seen: 0, at: ~U[2026-11-16 07:00:00Z]},
        ~U[2026-11-16 08:30:00Z]
      )

    assert_received {:alert, %{text: "Antibiotics", next: "2026-11-17T09:00"}}
    assert_received {:alert, %{text: "Bad until", repeat: nil, next: nil}}
    refute_received {:alert, _}

    # Tuesday is the end date: alerts with next: nil so Done checks it off.
    state = Reminders.pass(%{state | at: ~U[2026-11-17 07:00:00Z]}, ~U[2026-11-17 08:30:00Z])
    assert_received {:alert, %{text: "Antibiotics", next: nil}}
    refute_received {:alert, _}

    # Wednesday is past the end date: silent.
    Reminders.pass(%{state | at: ~U[2026-11-18 07:00:00Z]}, ~U[2026-11-18 08:30:00Z])
    refute_received {:alert, _}
  end
end
