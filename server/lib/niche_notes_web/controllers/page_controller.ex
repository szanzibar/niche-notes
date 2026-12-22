defmodule NicheNotesWeb.PageController do
  use NicheNotesWeb, :controller

  alias NicheNotes.{Accounts, WebPage}

  # A link guest has no business making the server visit addresses.
  def show(conn, %{"url" => url}) do
    cond do
      Accounts.User.guest?(Accounts.get_user(conn.assigns.current_user_id)) ->
        send_resp(conn, :forbidden, "")

      page = fetched(url) ->
        # The bytes of someone else's page never run as one of ours.
        conn
        |> put_resp_header("x-content-type-options", "nosniff")
        |> put_resp_header("x-page-type", page.type)
        |> put_resp_header("x-page-url", page.url)
        |> put_resp_content_type("application/octet-stream", nil)
        |> send_resp(:ok, page.body)

      true ->
        send_resp(conn, :unprocessable_entity, "")
    end
  end

  defp fetched(url) do
    case WebPage.fetch(url) do
      {:ok, page} -> page
      :error -> nil
    end
  end
end
