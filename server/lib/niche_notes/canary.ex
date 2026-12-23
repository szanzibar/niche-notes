defmodule NicheNotes.Canary do
  @moduledoc """
  A second BEAM that opens each guest's edit before the server does. The Y.js library is native code, so an edit
  that crashes it takes its whole BEAM down, and a guest's link can leak to anyone.
  """
  use GenServer

  def start_link(_), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  def survives?(update), do: GenServer.call(__MODULE__, {:open, update}, :infinity)

  @impl true
  def init(nil) do
    Process.flag(:trap_exit, true)
    {:ok, nil}
  end

  # Started at the first guest's edit, since it holds 84 MB.
  @impl true
  def handle_call({:open, update}, _from, peer) do
    peer = peer || start()

    try do
      {:reply, :peer.call(peer, __MODULE__, :open, [update], :timer.seconds(5)), peer}
    catch
      _, _ ->
        Process.exit(peer, :kill)
        {:reply, false, nil}
    end
  end

  @impl true
  def handle_info({:EXIT, peer, _reason}, peer), do: {:noreply, nil}
  def handle_info({:EXIT, _old, _reason}, peer), do: {:noreply, peer}

  @doc false
  def open(update) do
    doc = Yex.Doc.new()

    match?({:ok, _}, Yex.merge_updates([update])) and Yex.apply_update(doc, update) == :ok and
      match?({:ok, _}, Yex.encode_state_as_update(doc))
  end

  # A release's own `erl` boots the whole app, so this names the plain one and its boot file.
  defp start do
    root = to_string(:code.root_dir())
    [boot | _] = Path.wildcard("#{root}/releases/*/start_clean.boot")

    # Small stacks, so it crashes on less than the server would.
    flags = ~w(+sss 32 +sssdcpu 32 +S 1 +SDcpu 1 +SDio 1 +A 1)
    boot = ["-boot_var", "RELEASE_LIB", "#{root}/lib", "-boot", Path.rootname(boot)]

    {:ok, peer, _node} =
      :peer.start_link(%{
        connection: :standard_io,
        exec: ~c"#{root}/erts-#{:erlang.system_info(:version)}/bin/erl",
        args: Enum.map(boot ++ flags ++ ["-pa"], &to_charlist/1) ++ :code.get_path()
      })

    peer
  end
end
