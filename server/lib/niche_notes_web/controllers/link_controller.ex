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
        <p>This is a note in Niche Notes. Open this link in a browser, or read and edit the note with this script on Node 22 or newer:</p>
        <pre>
        mkdir -p niche-note &amp;&amp; cd niche-note
        npm i --prefix . yjs phoenix @tiptap/core @tiptap/starter-kit @tiptap/markdown @tiptap/extension-list @tiptap/extension-highlight @tiptap/extension-table @tiptap/y-tiptap
        curl -fsSO https://raw.githubusercontent.com/szanzibar/niche-notes/main/client/scripts/note.mjs
        node note.mjs #{current_url(conn)} show
        </pre>
        <p>show prints the note as Markdown and saves its photos as the files it names. add puts Markdown at the end of the note, from stdin as in <code>node note.mjs LINK add &lt;&lt;'EOF'</code>: headings, bold, italic, strikethrough, ==highlight==, code, links, lists, "- [ ]" tasks, tables, quotes, code blocks and rules. Its other commands are check "ITEM", bullet "HEADING" "TEXT" and rewrite "OLD" "NEW". Run it from that folder, since it keeps its sign-in there. A link that can only read refuses edits.</p>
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
