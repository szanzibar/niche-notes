defmodule NicheNotes.WebPage do
  @moduledoc """
  One public page or picture, read for a device, which other sites' CORS rules keep from reading it.

  Only public addresses over http and https are read, on every redirect too, so a member can't reach
  what sits beside the server.
  """

  @max_bytes 10_000_000
  @redirects 5
  # For one name, redirects included, so a site that trickles its answer can't hold us.
  @timeout 6_000

  # Sites let in the preview readers they know, and each knows others: WhatsApp's, iMessage's, then Slack's.
  @user_agents [
    "WhatsApp/2.23.20.0 A",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) " <>
      "Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)"
  ]

  @doc """
  The page or picture at `url` as `{:ok, %{body, type, url}}`, after redirects, or `:error`.

  A page that doesn't describe itself is most likely a bot check, so it counts only when no name gets a better one.
  """
  def fetch(url) do
    Enum.reduce_while(@user_agents, :error, fn user_agent, best ->
      task = Task.async(fn -> read(url, user_agent, @redirects) end)

      case Task.yield(task, @timeout) || Task.shutdown(task) do
        {:ok, {:ok, page}} ->
          cond do
            not html?(page.type) or String.contains?(page.body, "og:title") ->
              {:halt, {:ok, page}}

            best == :error ->
              {:cont, {:ok, page}}

            true ->
              {:cont, best}
          end

        _ ->
          {:cont, best}
      end
    end)
  end

  defp read(url, user_agent, redirects) do
    with {:ok, %URI{scheme: scheme, host: host, port: port} = uri}
         when scheme in ["http", "https"] <-
           URI.new(url),
         true <- port == URI.default_port(scheme),
         {:ok, address} <- public_address(host),
         {:ok, response} <- get(uri, address, user_agent) do
      case response do
        %{status: status} when status in [301, 302, 303, 307, 308] and redirects > 0 ->
          with [to | _] <- Req.Response.get_header(response, "location") do
            # Some sites redirect to a path with raw non-ASCII letters.
            to = URI.merge(uri, URI.encode(to, &(&1 < 128)))
            read(to_string(to), user_agent, redirects - 1)
          else
            [] -> :error
          end

        %{status: status, body: body} when status in 200..299 ->
          type = type(response)
          # A cut-off picture is no picture, while a page only needs its head.
          if byte_size(body) > @max_bytes and not html?(type),
            do: :error,
            else: {:ok, %{body: body, type: type, url: to_string(uri)}}

        _ ->
          :error
      end
    else
      _ -> :error
    end
  end

  defp public_address(host) do
    addresses = addresses(host || "")
    # The server's own address leads to whatever its proxy shows only to the home network.
    own = addresses(NicheNotesWeb.Endpoint.host())

    if addresses != [] and Enum.all?(addresses, &(public?(&1) and &1 not in own)),
      do: {:ok, hd(addresses)},
      else: :error
  end

  defp addresses(host) do
    case :inet.getaddrs(String.to_charlist(host), :inet) do
      {:ok, addresses} -> addresses
      {:error, _} -> []
    end
  end

  defp public?({a, b, c, _}) do
    not (a in [0, 10, 127] or a >= 224 or
           (a == 100 and b in 64..127) or
           (a == 172 and b in 16..31) or
           (a == 198 and b in 18..19) or
           {a, b} in [{169, 254}, {192, 168}] or
           {a, b, c} == {192, 0, 0})
  end

  # Connects to the address that was checked, since a second lookup of the name could answer with a private one.
  # The connection's pool belongs to the task that reads the page and ends with it, since one left behind for every
  # site fills the server's memory.
  defp get(uri, address, user_agent) do
    url = %{uri | host: to_string(:inet.ntoa(address))}
    tag = make_ref()

    pool =
      {Finch.Pool,
       finch: __MODULE__,
       pool: Finch.Pool.new("#{url.scheme}://#{url.host}", tag: tag),
       size: 1,
       conn_opts: [hostname: uri.host, transport_opts: [timeout: @timeout]]}

    {:ok, _} = Supervisor.start_link([pool], strategy: :one_for_one)

    options = [
      url: url,
      headers: [user_agent: user_agent],
      redirect: false,
      retry: false,
      decode_body: false,
      finch: [name: __MODULE__, pool_tag: tag],
      receive_timeout: @timeout,
      into: &collect/2
    ]

    Req.get(options ++ Application.get_env(:niche_notes, :web_page_req, []))
  end

  # A page's title and picture are named in its head, so reading stops there.
  defp collect({:data, data}, {request, response}) do
    body = response.body <> data
    # `</head>` can straddle two chunks.
    from = max(byte_size(response.body) - 6, 0)

    end_of_head =
      html?(type(response)) &&
        :binary.match(body, "</head>", scope: {from, byte_size(body) - from})

    case end_of_head do
      {at, length} ->
        {:halt, {request, %{response | body: binary_part(body, 0, at + length)}}}

      _ ->
        done = if byte_size(body) > @max_bytes, do: :halt, else: :cont
        {done, {request, %{response | body: body}}}
    end
  end

  defp type(response),
    do: response |> Req.Response.get_header("content-type") |> List.first("")

  defp html?(type), do: String.starts_with?(String.downcase(type), "text/html")
end
