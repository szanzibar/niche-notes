import Config

e2e? = System.get_env("E2E") == "1"

config :niche_notes, e2e: e2e?

config :niche_notes, NicheNotes.Repo,
  database: System.get_env("DATABASE_PATH") || Path.expand("../data/dev.db", __DIR__),
  pool_size: if(e2e?, do: 1, else: 5),
  queue_target: if(e2e?, do: 5_000, else: 50),
  queue_interval: if(e2e?, do: 10_000, else: 1_000),
  busy_timeout: if(e2e?, do: 15_000, else: 2_000),
  synchronous: if(e2e?, do: :off, else: :normal),
  stacktrace: not e2e?,
  show_sensitive_data_on_connection_error: not e2e?

config :niche_notes, NicheNotesWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}],
  check_origin: false,
  code_reloader: not e2e?,
  debug_errors: not e2e?,
  secret_key_base: "X4WucKVgzy5H6UY/tYeVuLIaxGSdCMo/dAWrbEr77Iya0zlSgfrXvG9h8Te4VDRK",
  watchers: []

config :logger, :default_formatter, format: "[$level] $message\n"
if e2e?, do: config(:logger, level: :warning)
config :phoenix, :stacktrace_depth, 20
config :phoenix, :plug_init_mode, if(e2e?, do: :compile, else: :runtime)

# dev.sh exports these from the repo's .env.
config :niche_notes, :google,
  client_id: System.get_env("GOOGLE_CLIENT_ID"),
  client_secret: System.get_env("GOOGLE_CLIENT_SECRET")
