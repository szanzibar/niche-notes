defmodule NicheNotesWeb.PageControllerTest do
  use NicheNotesWeb.ConnCase

  import NicheNotesWeb.ChannelCase, only: [user!: 1]

  # Public addresses written as numbers need no name lookup.
  @page "http://93.184.216.34/"

  setup %{conn: conn} do
    %{conn: init_test_session(conn, %{user_id: user!("me").id})}
  end

  defp read(conn, url), do: get(conn, "/api/page?" <> URI.encode_query(url: url))

  defp stub(plug), do: Req.Test.stub(NicheNotes.WebPage, plug)

  defp html(conn, chunks) do
    conn =
      conn
      |> Plug.Conn.put_resp_content_type("text/html", "latin1")
      |> Plug.Conn.send_chunked(200)

    Enum.reduce(chunks, conn, fn chunk, conn ->
      {:ok, conn} = Plug.Conn.chunk(conn, chunk)
      conn
    end)
  end

  test "a page comes back as bytes, with its type and address in headers", %{conn: conn} do
    stub(fn
      %{request_path: "/"} = conn ->
        conn |> Plug.Conn.put_resp_header("location", "/kimchi") |> Plug.Conn.send_resp(301, "")

      conn ->
        html(conn, ["<head><title>Kimchi</title></he", "ad><body>the rest", "more"])
    end)

    conn = read(conn, @page)
    assert response(conn, 200) == "<head><title>Kimchi</title></head>"
    assert get_resp_header(conn, "content-type") == ["application/octet-stream"]
    assert get_resp_header(conn, "x-content-type-options") == ["nosniff"]
    assert get_resp_header(conn, "x-page-type") == ["text/html; charset=latin1"]
    assert get_resp_header(conn, "x-page-url") == [@page <> "kimchi"]
  end

  test "a picture over 10 MB and a site's refusal are no page", %{conn: conn} do
    stub(fn
      %{request_path: "/big"} = conn ->
        conn
        |> Plug.Conn.put_resp_content_type("image/jpeg")
        |> Plug.Conn.send_resp(200, :binary.copy("x", 10_000_001))

      conn ->
        Plug.Conn.send_resp(conn, 503, "no")
    end)

    assert response(read(conn, @page <> "big"), 422)
    assert response(read(conn, @page), 422)
  end

  test "private and local addresses are refused, on a redirect too", %{conn: conn} do
    test = self()

    stub(fn conn ->
      send(test, {:asked, conn.host})

      conn
      |> Plug.Conn.put_resp_header("location", "http://192.168.1.1/admin")
      |> Plug.Conn.send_resp(302, "")
    end)

    for url <- [
          "http://127.0.0.1/",
          "http://localhost/",
          "http://2130706433/",
          "http://10.0.0.5/",
          "http://172.20.0.2/",
          "http://169.254.169.254/latest/meta-data",
          "http://100.100.1.1/",
          "http://[::1]/",
          "http://93.184.216.34:4000/",
          "ftp://93.184.216.34/"
        ] do
      assert response(read(conn, url), 422), url
    end

    refute_received {:asked, _}

    assert response(read(conn, @page), 422)
    assert_received {:asked, "93.184.216.34"}
    refute_received {:asked, "192.168.1.1"}
  end

  test "a site that turns one name away is asked under the next", %{conn: conn} do
    stub(fn conn ->
      case {conn.request_path, Plug.Conn.get_req_header(conn, "user-agent")} do
        {"/kimchi", ["WhatsApp" <> _]} -> html(conn, ["<title>Are you human?</title></head>"])
        {"/kimchi", ["Mozilla" <> _]} -> html(conn, [~s(<meta property="og:title"></head>)])
        {"/plain", ["Slackbot" <> _]} -> html(conn, ["<title>Plain</title></head>"])
        _ -> Plug.Conn.send_resp(conn, 403, "no")
      end
    end)

    assert response(read(conn, @page <> "kimchi"), 200) == ~s(<meta property="og:title"></head>)
    assert response(read(conn, @page <> "plain"), 200) == "<title>Plain</title></head>"
  end

  test "the address that was checked is the one asked, and never the server's own", %{conn: conn} do
    lookup = :inet_db.res_option(:lookup)
    :inet_db.set_lookup([:file])
    :inet_db.add_host({93, 184, 216, 34}, [~c"kimchi.test"])
    # The server's own name in tests.
    :inet_db.add_host({93, 184, 216, 35}, [~c"localhost"])

    on_exit(fn ->
      :inet_db.del_host({93, 184, 216, 34})
      :inet_db.del_host({93, 184, 216, 35})
      :inet_db.set_lookup(lookup)
    end)

    stub(fn conn -> html(conn, [conn.host, "</head>"]) end)

    conn = read(conn, "http://kimchi.test/")
    assert response(conn, 200) == "93.184.216.34</head>"
    assert get_resp_header(conn, "x-page-url") == ["http://kimchi.test/"]
    assert response(read(recycle(conn), "http://93.184.216.35/"), 422)
  end

  test "reading a page leaves no connection pool behind", %{conn: conn} do
    stub(fn conn -> html(conn, ["<title>Kimchi</title></head>"]) end)
    assert response(read(conn, @page), 200)
    # They end just after the task they belong to.
    Process.sleep(100)
    assert Registry.count(NicheNotes.WebPage) == 0
  end

  test "a guest reads no page", %{conn: conn} do
    {:ok, guest} = NicheNotes.Accounts.create_guest()
    stub(fn _ -> raise "asked" end)

    assert conn |> init_test_session(%{user_id: guest.id}) |> read(@page) |> response(403)
  end
end
