defmodule NicheNotesWeb.SPAController do
  use NicheNotesWeb, :controller

  @index if(Application.compile_env(:niche_notes, :e2e, false),
           do: "priv/e2e-static/index.html",
           else: "priv/static/index.html"
         )

  def index(conn, _params) do
    conn
    |> put_resp_content_type("text/html")
    |> send_file(200, Application.app_dir(:niche_notes, @index))
  end
end
