defmodule NicheNotes.WebPage do
  @moduledoc """
  One public page or picture, read for a device, which other sites' CORS rules keep from reading it.

  Only public addresses over http and https are read, on every redirect too, so a member can't reach
  what sits beside the server.
  """

  @max_bytes 10_000_000
  @redirects 5
  @timeout 8_000
  # The name iMessage reads pages under, since shops like Galaxus and Amazon refuse one they don't know.
  @user_agent "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) " <>
                "Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0"

  @doc "The page or picture at `url` as `{:ok, %{body, type, url}}`, after redirects, or `:error`."
  def fetch(url, redirects \\ @redirects) do
    with {:ok, %URI{scheme: scheme, host: host, port: port} = uri}
         when scheme in ["http", "https"] <-
           URI.new(url),
         true <- port == URI.default_port(scheme),
         true <- public?(host),
         {:ok, response} <- get(uri) do
      case response do
        %{status: status} when status in [301, 302, 303, 307, 308] and redirects > 0 ->
          with [to | _] <- Req.Response.get_header(response, "location") do
            # Some sites redirect to a path with raw non-ASCII letters.
            fetch(to_string(URI.merge(uri, URI.encode(to, &(&1 < 128)))), redirects - 1)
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

  # Known and accepted: a host that changes its address between this check and the request.
  defp public?(host) do
    case :inet.getaddrs(String.to_charlist(host || ""), :inet) do
      {:ok, addresses} -> Enum.all?(addresses, &public_address?/1)
      {:error, _} -> false
    end
  end

  defp public_address?({a, b, c, _}) do
    not (a in [0, 10, 127] or a >= 224 or
           (a == 100 and b in 64..127) or
           (a == 172 and b in 16..31) or
           (a == 198 and b in 18..19) or
           {a, b} in [{169, 254}, {192, 168}] or
           {a, b, c} == {192, 0, 0})
  end

  defp get(uri) do
    options = [
      url: uri,
      headers: [user_agent: user_agent(uri.host)],
      redirect: false,
      retry: false,
      decode_body: false,
      connect_options: [timeout: @timeout],
      receive_timeout: @timeout,
      into: &collect/2
    ]

    Req.get(options ++ Application.get_env(:niche_notes, :web_page_req, []))
  end

  # YouTube gives iMessage the channel's name as the title of a video.
  defp user_agent(host) do
    if String.ends_with?(host, "youtube.com"),
      do: "Mozilla/5.0 (compatible; NicheNotes/1.0; link preview)",
      else: @user_agent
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
