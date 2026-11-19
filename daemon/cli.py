"""
CLI commands for Narad.
"""
import asyncio
import click
from rich.console import Console
from rich.table import Table
from rich.panel import Panel
from rich.text import Text

from daemon.state import StateManager
from daemon.plugins import plugin_registry
from daemon.plugins.github import GitHubPlugin, GitLabPlugin
from daemon.ai.rules import RulesEngine
from daemon.ai.ollama import OllamaClient
from daemon.alerts import AlertEngine, TelegramNotifier


console = Console()


@click.group()
@click.option('--config-dir', default='/app/config', help='Config directory')
@click.option('--data-dir', default='/data', help='Data directory')
@click.pass_context
def cli(ctx, config_dir, data_dir):
    """Narad - Security & DevOps Observer CLI."""
    ctx.ensure_object(dict)
    ctx.obj['config_dir'] = config_dir
    ctx.obj['data_dir'] = data_dir


@cli.command()
@click.pass_context
def runs(ctx):
    """List recent runs."""
    async def _list_runs():
        state = StateManager(ctx.obj['data_dir'])
        await state.initialize()
        
        runs = await state.get_runs(limit=20)
        
        table = Table(title="Recent Runs")
        table.add_column("ID", style="cyan")
        table.add_column("App", style="magenta")
        table.add_column("Env", style="green")
        table.add_column("Status", style="yellow")
        table.add_column("Outcome", style="bold")
        table.add_column("Started", style="dim")
        
        for run in runs:
            table.add_row(
                str(run.id),
                run.app_name,
                run.environment,
                run.status,
                run.outcome or "—",
                run.started_at.strftime("%m-%d %H:%M") if run.started_at else "—"
            )
        
        console.print(table)
        await state.close()
    
    asyncio.run(_list_runs())


@cli.command()
@click.argument('run_id', type=int)
@click.pass_context
def run_detail(ctx, run_id):
    """Show details for a specific run."""
    async def _show_run():
        state = StateManager(ctx.obj['data_dir'])
        await state.initialize()
        
        run = await state.get_run(run_id)
        if not run:
            console.print(f"[red]Run {run_id} not found[/red]")
            return
        
        console.print(Panel(f"[bold cyan]Run #{run.id}[/bold cyan]"))
        console.print(f"App: {run.app_name}")
        console.print(f"Environment: {run.environment}")
        console.print(f"Status: {run.status}")
        console.print(f"Outcome: {run.outcome or '—'}")
        console.print(f"Started: {run.started_at}")
        console.print(f"Finished: {run.finished_at or '—'}")
        
        if run.details:
            console.print("\n[bold]Details:[/bold]")
            for k, v in run.details.items():
                console.print(f"  {k}: {v}")
        
        if run.plugin_results:
            console.print("\n[bold]Plugin Results:[/bold]")
            for plugin, results in run.plugin_results.items():
                console.print(f"  {plugin}: {len(results)} checks")
        
        await state.close()
    
    asyncio.run(_show_run())


@cli.command()
@click.pass_context
def events(ctx):
    """Show recent events."""
    async def _list_events():
        state = StateManager(ctx.obj['data_dir'])
        await state.initialize()
        
        events = await state.get_events(limit=50)
        
        table = Table(title="Recent Events")
        table.add_column("Time", style="dim")
        table.add_column("Level", style="bold")
        table.add_column("Source", style="cyan")
        table.add_column("Message", style="white")
        
        for event in events[-50:]:
            level_color = {
                "info": "blue",
                "warning": "yellow",
                "error": "red",
                "debug": "dim",
            }.get(event.level, "white")
            
            table.add_row(
                event.timestamp.strftime("%H:%M:%S"),
                f"[{level_color.get(event.level, 'white')}]{event.level}[/]",
                event.source,
                event.message[:80]
            )
        
        console.print(table)
        await state.close()
    
    asyncio.run(_list_events())


@cli.command()
@click.pass_context
def status(ctx):
    """Show system status."""
    async def _status():
        from daemon.state import StateManager
        state = StateManager(ctx.obj['data_dir'])
        await state.initialize()
        
        runs = await state.get_runs(status="running", limit=10)
        
        console.print(Panel("[bold cyan]Narad Status[/bold cyan]"))
        console.print(f"Active runs: {len(runs)}")
        
        if runs:
            for run in runs:
                console.print(f"  #{run.id} {run.app_name}/{run.environment} - {run.status}")
        
        await state.close()
    
    asyncio.run(_status())


@cli.command()
@click.option('--host', default='http://ollama:11434', help='Ollama host')
@click.option('--model', default='llama3.1:8b', help='Model name')
@click.pass_context
def ollama_test(ctx, host, model):
    """Test Ollama connection."""
    async def _test():
        client = OllamaClient(host=host, model=model)
        console.print(f"Testing Ollama at {host} with model {model}...")
        
        healthy = await client.health_check()
        if healthy:
            console.print("[green]✓ Ollama is healthy[/green]")
            resp = await client.generate("Say hello in one word")
            console.print(f"Response: {resp}")
        else:
            console.print("[red]✗ Ollama not reachable[/red]")
    
    asyncio.run(_test())


@cli.command()
@click.pass_context
def test_plugins(ctx):
    """Test all enabled plugins."""
    async def _test():
        from daemon.state import StateManager
        from daemon.config import load_config
        from daemon.plugins import plugin_registry
        from daemon.plugins.github import GitHubPlugin, GitLabPlugin
        
        config_dir = ctx.obj['config_dir']
        data_dir = ctx.obj['data_dir']
        
        config = load_config(config_dir)
        state = StateManager(data_dir)
        await state.initialize()
        
        # Register plugins
        plugin_registry.register_class(GitHubPlugin)
        plugin_registry.register_class(GitLabPlugin)
        
        # Create plugin instances
        github_config = config.plugins.github.config if config.plugins.github.enabled else {}
        gitlab_config = config.plugins.gitlab.config if config.plugins.gitlab.enabled else {}
        
        gh = plugin_registry.create_plugin("github", github_config, state)
        gl = plugin_registry.create_plugin("gitlab", gitlab_config, state)
        
        if gh:
            console.print("[green]✓ GitHub plugin created[/green]")
        if gl:
            console.print("[green]✓ GitLab plugin created[/green]")
        
        await state.close()
    
    asyncio.run(_test())


@cli.command()
@click.pass_context
def test_rules(ctx):
    """Test rules engine."""
    async def _test():
        engine = RulesEngine()
        
        test_data = {
            "cpu_percent": 85,
            "memory_percent": 90,
            "disk_percent": 95,
            "error_rate_per_min": 15,
            "pod_restarts": 15,
            "pod_name": "test-pod",
            "cert_days_remaining": 7,
            "secret_drift": True,
            "namespace": "production",
            "secret_name": "api-keys",
        }
        
        alerts = engine.evaluate(test_data)
        
        console.print(Panel("[bold cyan]Rules Engine Test[/bold cyan]"))
        
        table = Table(title="Generated Alerts")
        table.add_column("Rule", style="cyan")
        table.add_column("Severity", style="bold")
        table.add_column("Message", style="white")
        
        for alert in alerts:
            color = {"info": "blue", "warning": "yellow", "critical": "red"}.get(alert['severity'], 'white')
            table.add_row(
                alert['rule'],
                f"[{color}]{alert['severity'].upper()}[/]",
                alert['message']
            )
        
        console.print(table)
    
    asyncio.run(_test())


@cli.command()
@click.option('--host', default='http://ollama:11434', help='Ollama host')
@click.option('--model', default='llama3.1:8b', help='Model name')
@click.pass_context
def ollama_analyze(ctx, host, model):
    """Analyze logs with Ollama."""
    async def _analyze():
        client = OllamaClient(host=host, model=model)
        
        console.print("[yellow]Paste logs (Ctrl+D to finish):[/yellow]")
        import sys
        logs = sys.stdin.read()
        
        if not logs.strip():
            console.print("[red]No logs provided[/red]")
            return
        
        console.print("[yellow]Analyzing...[/yellow]")
        result = await client.analyze_logs(logs)
        
        console.print(Panel("[bold cyan]Analysis Result[/bold cyan]"))
        for key, value in result.items():
            if isinstance(value, list):
                console.print(f"\n[bold]{key}:[/bold]")
                for item in value:
                    console.print(f"  • {item}")
            else:
                console.print(f"[bold]{key}:[/bold] {value}")
    
    asyncio.run(_analyze())


if __name__ == '__main__':
    cli()