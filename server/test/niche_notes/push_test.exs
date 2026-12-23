defmodule NicheNotes.PushTest do
  use NicheNotes.DataCase

  import NicheNotesWeb.ChannelCase, only: [user!: 1, edit!: 2]
  import Plug.Conn, only: [get_req_header: 2, send_resp: 3]
  alias NicheNotes.{Docs, Push, Widgets}

  defp decode(text), do: Base.url_decode64!(text, padding: false)
  defp encode(bytes), do: Base.url_encode64(bytes, padding: false)

  test "encrypts the way RFC 8291's example does" do
    sender = {
      decode(
        "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
      ),
      decode("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")
    }

    receiver =
      decode(
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
      )

    message = "When I grow up, I want to be a watermelon"

    body =
      Push.encrypt(
        message,
        receiver,
        decode("BTBZMqHH6r4Tts7J_aSIgg"),
        sender,
        decode("DGv6ra1nlYgDCS1FRnbzlw")
      )

    assert encode(body) ==
             "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  end

  test "a subscription no alert could be sent to is never stored" do
    me = user!("me")
    {public, _} = :crypto.generate_key(:ecdh, :prime256v1)
    auth = encode(:crypto.strong_rand_bytes(16))
    good = %{"p256dh" => encode(public), "auth" => auth}
    off_curve = %{"p256dh" => encode(<<4>> <> :binary.copy(<<1>>, 64)), "auth" => auth}

    assert {:error, _} =
             Push.subscribe(me.id, %{"endpoint" => "https://", "keys" => good}, "Etc/UTC")

    assert_raise ErlangError, fn ->
      Push.subscribe(
        me.id,
        %{"endpoint" => "https://push.example/me", "keys" => off_curve},
        "Etc/UTC"
      )
    end

    assert Push.subscriptions([me.id]) == []
  end

  test "a push is signed for its push service, and a device that unsubscribed is forgotten" do
    me = user!("me")
    {public, _} = :crypto.generate_key(:ecdh, :prime256v1)
    keys = %{"p256dh" => encode(public), "auth" => encode(:crypto.strong_rand_bytes(16))}

    {:ok, device} =
      Push.subscribe(
        me.id,
        %{"endpoint" => "https://push.example/me", "keys" => keys},
        "America/Denver"
      )

    assert {:error, _} =
             Push.subscribe(
               me.id,
               %{"endpoint" => "https://push.example/me", "keys" => keys},
               "Mars/Olympus"
             )

    test = self()

    Req.Test.stub(Push, fn conn ->
      send(test, conn)
      send_resp(conn, 201, "")
    end)

    assert :ok = Push.send(device, %{title: "Pay rent"})
    assert_received %Plug.Conn{host: "push.example"} = conn

    ["vapid t=" <> jwt, "k=" <> key] =
      conn |> get_req_header("authorization") |> hd() |> String.split(", ")

    assert key == Push.public_key()
    [header, claims, signature] = String.split(jwt, ".")
    <<r::256, s::256>> = decode(signature)
    der = :public_key.der_encode(:"ECDSA-Sig-Value", {:"ECDSA-Sig-Value", r, s})

    assert :crypto.verify(:ecdsa, :sha256, header <> "." <> claims, der, [
             decode(key),
             :prime256v1
           ])

    assert %{"aud" => "https://push.example"} = Jason.decode!(decode(claims))

    Req.Test.stub(Push, fn conn ->
      send(test, conn.host)

      conn
      |> Plug.Conn.put_resp_header("location", "http://127.0.0.1/internal")
      |> send_resp(302, "")
    end)

    ExUnit.CaptureLog.capture_log(fn -> Push.send(device, %{title: "Pay rent"}) end)
    assert_received "push.example"
    refute_received "127.0.0.1"

    Req.Test.stub(Push, &send_resp(&1, 410, ""))
    Push.send(device, %{title: "Pay rent"})
    assert Push.subscriptions([me.id]) == []
  end

  # Firebase as a service account whose key is returned, with each message sent to this test.
  defp firebase! do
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
        {:ok, body, conn} = Plug.Conn.read_body(conn)
        send(test, {:grant, URI.decode_query(body)})
        Req.Test.json(conn, %{"access_token" => "an hour"})

      conn ->
        {:ok, body, conn} = Plug.Conn.read_body(conn)
        send(test, {:firebase, conn, Jason.decode!(body)})
        Req.Test.json(conn, %{})
    end)

    key
  end

  test "the Android app's alerts go to Firebase as the service account, and a token Firebase forgot is dropped" do
    me = user!("me")
    assert {:error, _} = Push.subscribe(me.id, %{"fcm" => ""}, "America/Denver")
    {:ok, device} = Push.subscribe(me.id, %{"fcm" => "phone"}, "America/Denver")

    key = firebase!()

    assert :ok = Push.send(device, %{title: "Pay rent", note: "n1", repeat: nil})

    assert_received {:grant, %{"assertion" => jwt}}
    [header, claims, signature] = String.split(jwt, ".")
    public = {:RSAPublicKey, elem(key, 2), elem(key, 3)}
    assert :public_key.verify(header <> "." <> claims, :sha256, decode(signature), public)

    assert %{
             "iss" => "alerts@niche.iam.gserviceaccount.com",
             "aud" => "https://oauth2.googleapis.com/token"
           } =
             Jason.decode!(decode(claims))

    assert_received {:firebase, conn, %{"message" => %{"token" => "phone", "data" => data}}}
    assert conn.request_path == "/v1/projects/niche/messages:send"
    assert get_req_header(conn, "authorization") == ["Bearer an hour"]
    assert data == %{"title" => "Pay rent", "note" => "n1"}

    Req.Test.stub(Push, fn
      %{host: "oauth2.googleapis.com"} = conn ->
        Req.Test.json(conn, %{"access_token" => "an hour"})

      conn ->
        send_resp(conn, 404, "")
    end)

    Push.send(device, %{title: "Pay rent"})
    assert Push.subscriptions([me.id]) == []
  end

  test "a changed note has the Android app of everyone on it redraw its widgets, once a minute" do
    me = user!("me")
    other = user!("other")
    stranger = user!("stranger")
    note = Ecto.UUID.generate()
    {:ok, _} = Docs.open(note, me.id)
    {:ok, _} = Docs.share(note, me.id, other.id)

    for {user, token} <- [{me, "mine"}, {other, "theirs"}, {stranger, "a stranger's"}],
        do: {:ok, _} = Push.subscribe(user.id, %{"fcm" => token}, "Europe/Amsterdam")

    firebase!()
    {_, seen} = Docs.changed_since(0)
    assert Widgets.pass(seen) == seen
    refute_received {:firebase, _, _}

    for title <- ["Groc", "Groceries"],
        do: edit!(note, &Yex.Map.set(Yex.Doc.get_map(&1, "meta"), "title", title))

    seen = Widgets.pass(seen)

    for token <- ["mine", "theirs"] do
      assert_received {:firebase, _,
                       %{
                         "message" => %{
                           "token" => ^token,
                           "data" => %{"widgets" => "refresh"},
                           "android" => %{"priority" => "normal", "collapse_key" => "widgets"}
                         }
                       }}
    end

    refute_received {:firebase, _, _}
    Widgets.pass(seen)
    refute_received {:firebase, _, _}
  end
end
