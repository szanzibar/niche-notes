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
        %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-14 07:00:00Z]},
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
        %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-16 07:00:00Z]},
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

  test "Snooze alerts a repeating line again once, and its other days keep their time, while it moves a one-off line" do
    me = user!("me")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)

    edit!(note, fn doc ->
      items =
        for {text, repeat} <- [
              {"Vitamins", "FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA"},
              {"Call", nil}
            ] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
          attrs = %{"checked" => false, "due" => "2026-11-16T09:00"}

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

    :ok = Push.listen(me.id, "Europe/Amsterdam")

    # Monday at 9:00 in Amsterdam, 8:00 UTC, both come due, and both are snoozed to 10:30.
    state =
      Reminders.pass(
        %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-16 07:00:00Z]},
        ~U[2026-11-16 08:30:00Z]
      )

    assert_received {:alert, %{text: "Vitamins"}}
    assert_received {:alert, %{text: "Call"}}

    for text <- ["Vitamins", "Call"],
        do:
          {:ok, _, _} =
            Docs.change_line(note, me.id, "2026-11-16T09:00", text, [
              {"snooze", "2026-11-16T10:30"}
            ])

    assert {_title,
            [
              %{text: "Vitamins", due: "2026-11-16T09:00"},
              %{text: "Call", due: "2026-11-16T10:30"}
            ]} =
             Docs.dated_lines(note)

    state = Reminders.pass(state, ~U[2026-11-16 09:45:00Z])

    assert_received {:alert,
                     %{text: "Vitamins", due: "2026-11-16T09:00", next: "2026-11-17T09:00"}}

    assert_received {:alert, %{text: "Call", due: "2026-11-16T10:30"}}
    refute_received {:alert, _}

    # Tuesday the repeating line comes round at 9:00 again.
    state = Reminders.pass(%{state | at: ~U[2026-11-17 07:00:00Z]}, ~U[2026-11-17 08:30:00Z])
    assert_received {:alert, %{text: "Vitamins"}}
    refute_received {:alert, _}

    # Done after a snooze moves the line past it, so the snooze stays quiet.
    {:ok, _, _} =
      Docs.change_line(note, me.id, "2026-11-16T09:00", "Vitamins", [
        {"snooze", "2026-11-17T10:30"}
      ])

    {:ok, _, _} =
      Docs.change_line(note, me.id, "2026-11-16T09:00", "Vitamins", [{"due", "2026-11-18T09:00"}])

    Reminders.pass(state, ~U[2026-11-17 09:45:00Z])
    refute_received {:alert, _}
  end

  test "the nightly reminder opens the Due list while tasks are due or overdue, and turns off after three ignored nights" do
    me = user!("me")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)

    edit!(note, fn doc ->
      items =
        for {text, due} <- [{"Pay rent", "2026-11-16"}, {"Call mom", "2026-11-18T10:00"}] do
          paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
          Yex.XmlElementPrelim.new("taskItem", [paragraph], %{"checked" => false, "due" => due})
        end

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", items)
      )
    end)

    Docs.put_setting(me.id, "nightly", %{"time" => "21:00"})
    :ok = Push.listen(me.id, "Europe/Amsterdam")

    # 21:00 in Amsterdam is 20:00 UTC.
    night = fn state, day ->
      {:ok, from} = DateTime.new(day, ~T[19:00:00])
      {:ok, now} = DateTime.new(day, ~T[20:30:00])
      Reminders.pass(%{state | at: from}, now)
    end

    state =
      night.(%{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: nil}, ~D[2026-11-16])

    assert_received {:alert,
                     %{title: "1 task to finish or move", body: "Pay rent", page: "/?due"}}

    assert %{"missed" => +0.0} = Docs.setting(me.id, "nightly")

    # Rent still overdue the next night counts as ignored, and paying it starts the count again.
    state = night.(state, ~D[2026-11-17])
    assert_received {:alert, %{body: "Pay rent"}}
    assert %{"missed" => 1.0} = Docs.setting(me.id, "nightly")
    Docs.change_line(note, me.id, "2026-11-16", "Pay rent", [{"checked", true}])

    state = night.(state, ~D[2026-11-18])
    assert_received {:alert, %{title: "1 task to finish or move", body: "Call mom"}}
    assert %{"missed" => +0.0} = Docs.setting(me.id, "nightly")

    state = night.(state, ~D[2026-11-19])
    state = night.(state, ~D[2026-11-20])
    assert_received {:alert, %{body: "Call mom"}}
    assert_received {:alert, %{body: "Call mom"}}
    night.(state, ~D[2026-11-21])
    refute_received {:alert, _}
    assert Docs.setting(me.id, "nightly") == nil
  end

  test "a nightly setting that makes no sense doesn't stop the pass" do
    me = user!("me")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)
    :ok = Push.listen(me.id, "Europe/Amsterdam")

    edit!(note, fn doc ->
      paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from("Pay rent")])
      attrs = %{"checked" => false, "due" => "2026-11-15"}
      item = Yex.XmlElementPrelim.new("taskItem", [paragraph], attrs)

      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", [item])
      )
    end)

    pass = fn setting ->
      Docs.put_setting(me.id, "nightly", setting)

      Reminders.pass(
        %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-16 19:00:00Z]},
        ~U[2026-11-16 20:30:00Z]
      )
    end

    pass.(%{"time" => %{"at" => "21:00"}})
    refute_received {:alert, _}

    pass.(%{"time" => "21:00", "missed" => "twice"})
    assert_received {:alert, %{body: "Pay rent"}}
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
    state = %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-14 07:00:00Z]}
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
        %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-14 07:00:00Z]},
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
        %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-16 07:00:00Z]},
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

  test "ticking, moving or deleting a task that already came due dismisses its Android alert, not future ones or web push" do
    me = user!("me")
    other = user!("other")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)
    {:ok, _} = Docs.share(note, me.id, other.id)

    for {user, token} <- [{me, "mine"}, {other, "theirs"}],
        do: {:ok, _} = Push.subscribe(user.id, %{"fcm" => token}, "Europe/Amsterdam")

    {public, _} = :crypto.generate_key(:ecdh, :prime256v1)

    keys = %{
      "p256dh" => Base.url_encode64(public, padding: false),
      "auth" => Base.url_encode64(:crypto.strong_rand_bytes(16), padding: false)
    }

    {:ok, _} =
      Push.subscribe(
        me.id,
        %{"endpoint" => "https://push.example/web", "keys" => keys},
        "Europe/Amsterdam"
      )

    :ok = Push.listen(me.id, "Europe/Amsterdam")

    key = :public_key.generate_key({:rsa, 2048, 65537})

    account = %{
      "project_id" => "niche",
      "client_email" => "alerts@niche.iam.gserviceaccount.com",
      "token_uri" => "https://oauth2.googleapis.com/token",
      "private_key" =>
        :public_key.pem_encode([:public_key.pem_entry_encode(:PrivateKeyInfo, key)])
    }

    Application.put_env(
      :niche_notes,
      :firebase_service_account,
      account |> Jason.encode!() |> Base.encode64()
    )

    on_exit(fn -> Application.put_env(:niche_notes, :firebase_service_account, nil) end)
    test = self()

    Req.Test.stub(Push, fn
      %{host: "oauth2.googleapis.com"} = conn ->
        Req.Test.json(conn, %{"access_token" => "tok"})

      %{host: "fcm.googleapis.com"} = conn ->
        {:ok, body, conn} = Plug.Conn.read_body(conn)
        send(test, {:fcm, Jason.decode!(body)})
        Req.Test.json(conn, %{})

      conn ->
        send(test, {:web, conn.request_path})
        Plug.Conn.send_resp(conn, 201, "")
    end)

    item = fn text, attrs ->
      paragraph = Yex.XmlElementPrelim.new("paragraph", [Yex.XmlTextPrelim.from(text)])
      Yex.XmlElementPrelim.new("taskItem", [paragraph], attrs)
    end

    edit!(note, fn doc ->
      Yex.XmlFragment.push(
        Yex.Doc.get_xml_fragment(doc, "content"),
        Yex.XmlElementPrelim.new("taskList", [
          item.("Pay rent", %{"checked" => false, "due" => "2026-11-14T09:00"}),
          item.("Vitamins", %{
            "checked" => false,
            "due" => "2026-11-14T09:00",
            "repeat" => "FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA"
          }),
          item.("Call mom", %{
            "checked" => false,
            "due" => "2026-11-14T09:00",
            "assignee" => other.id
          }),
          item.("Tomorrow task", %{"checked" => false, "due" => "2026-11-15T09:00"})
        ])
      )
    end)

    # First pass at 08:30 UTC (09:30 Amsterdam): the three 09:00 tasks have come due.
    state =
      Reminders.pass(
        %{notes: %{}, seen: 0, nightly: %{}, people_seen: 0, at: ~U[2026-11-14 07:00:00Z]},
        ~U[2026-11-14 08:30:00Z]
      )

    # Drain the initial due alerts.
    for _ <- 1..5, do: assert_received({:fcm, _})
    for _ <- 1..2, do: assert_received({:web, "/web"})
    for _ <- 1..2, do: assert_received({:alert, _})

    # Tick Pay rent (shared), advance Vitamins (shared repeating), tick Call mom (assigned to other),
    # and tick Tomorrow task (future, never alerted).
    {:ok, _, _} =
      Docs.change_line(note, me.id, "2026-11-14T09:00", "Pay rent", [{"checked", true}])

    {:ok, _, _} =
      Docs.change_line(note, me.id, "2026-11-14T09:00", "Vitamins", [{"due", "2026-11-15T09:00"}])

    {:ok, _, _} =
      Docs.change_line(note, other.id, "2026-11-14T09:00", "Call mom", [{"checked", true}])

    {:ok, _, _} =
      Docs.change_line(note, me.id, "2026-11-15T09:00", "Tomorrow task", [{"checked", true}])

    Reminders.pass(state, ~U[2026-11-14 08:31:00Z])

    for {token, text} <- [
          {"mine", "Pay rent"},
          {"theirs", "Pay rent"},
          {"mine", "Vitamins"},
          {"theirs", "Vitamins"},
          {"theirs", "Call mom"}
        ] do
      assert_received {:fcm,
                       %{
                         "message" => %{
                           "token" => ^token,
                           "data" => %{
                             "dismiss" => "1",
                             "widgets" => "refresh",
                             "note" => ^note,
                             "text" => ^text
                           },
                           "android" => %{"priority" => "normal"}
                         }
                       }}
    end

    # Nothing for Tomorrow task, nothing for me on Call mom, and no silent web push or desktop alert.
    refute_received {:fcm, _}
    refute_received {:web, _}
    refute_received {:alert, _}
  end
end
