defmodule NicheNotesWeb.LinkController do
  use NicheNotesWeb, :controller

  alias NicheNotes.{Accounts, Docs}

  def index(conn, %{"doc_id" => doc_id}) do
    case Docs.links(doc_id, conn.assigns.current_user_id) do
      {:ok, links} -> json(conn, %{links: links})
      {:error, :forbidden} -> conn |> put_status(:forbidden) |> json(%{error: "forbidden"})
    end
  end

  def create(conn, %{"doc_id" => doc_id, "token" => token, "read_only" => read_only})
      when is_binary(token) and is_boolean(read_only) do
    case Docs.create_link(doc_id, conn.assigns.current_user_id, token, read_only) do
      :ok -> send_resp(conn, :no_content, "")
      {:error, :forbidden} -> conn |> put_status(:forbidden) |> json(%{error: "forbidden"})
    end
  end

  def delete(conn, %{"doc_id" => doc_id, "token" => token}) do
    me = conn.assigns.current_user_id

    case Docs.delete_link(doc_id, me, token) do
      {:ok, guests} ->
        NicheNotesWeb.DocChannel.close(doc_id, guests)
        shares_changed([me | guests])
        send_resp(conn, :no_content, "")

      {:error, :forbidden} ->
        conn |> put_status(:forbidden) |> json(%{error: "forbidden"})
    end
  end

  # A link preview fetches the URL without running scripts, so joining waits for the script, not the GET. An AI agent
  # that fetches it the same way reads the hidden steps instead.
  def open(conn, %{"link" => token}) do
    case Docs.by_link(token) do
      nil ->
        conn |> put_status(:not_found) |> text("This link has been turned off.")

      _link ->
        html(conn, """
        <!doctype html>
        <meta charset="utf-8">
        <title>Niche Notes</title>
        <div hidden>
        <p>This is a note in Niche Notes, a Y.js document with no plain-text API. Open this link in a browser, or sync the note with the yjs and phoenix npm packages:</p>
        <ol>
        <li>POST to this address and keep the session cookie it sets. The reply is JSON like {"to": "/n/NOTE_ID#link"}.</li>
        <li>GET /api/me with that cookie. The reply's "token" is the socket token.</li>
        <li>Connect a Phoenix Socket to /socket with params {token}, and join the channel "doc:NOTE_ID" with {since: 0}. The join reply's "updates" is a list of [seq, base64 Y.js update]. Apply each to a Y.Doc.</li>
        <li>The note's text is the Y.XmlFragment "content" in TipTap's ProseMirror schema: paragraph, heading, bulletList, orderedList, listItem, taskList, taskItem with a boolean "checked", table, codeBlock and blockquote. Its title is "title" in the Y.Map "meta".</li>
        <li>To edit, change the Y.Doc and push "update" with {update: base64 of the Y.js update}. A link that can only read refuses it. Others' edits arrive as "update" events.</li>
        </ol>
        </div>
        <script>
          fetch(location.pathname, {method: "POST"})
            .then((r) => r.json())
            .then(({to}) => location.replace(to))
        </script>
        """)
    end
  end

  # Someone without a session becomes a guest, signed in like anyone else, so live edits, cursors and offline work
  # for them.
  def join(conn, %{"link" => token}) do
    case Docs.by_link(token) do
      nil ->
        conn |> put_status(:not_found) |> text("This link has been turned off.")

      link ->
        user_id = get_session(conn, :user_id) || guest_id()
        :ok = Docs.join(link, user_id)
        shares_changed(Docs.member_ids(link.doc_id))

        # `#link` keeps the note in this browser, since the desktop app here may have no access to it.
        conn |> put_session(:user_id, user_id) |> json(%{to: "/n/#{link.doc_id}#link"})
    end
  end

  defp guest_id do
    {:ok, guest} = Accounts.create_guest()
    guest.id
  end

  defp shares_changed(user_ids) do
    for id <- user_ids, do: NicheNotesWeb.Endpoint.broadcast("user:#{id}", "shares_changed", %{})
  end
end
