use icecore::{CoreConfig, IceCoreEngine, InboundAuth, InboundConfig, OutboundConfig, RoutingMode};
use std::io::{self, BufRead, Write};

fn line() -> Result<String, &'static str> {
    let mut buf = String::new();
    io::stdin()
        .lock()
        .read_line(&mut buf)
        .map_err(|_| "stdin")?;
    Ok(buf)
}

#[tokio::main(worker_threads = 2)]
async fn main() -> Result<(), &'static str> {
    // Accept one concrete outbound only. Never inherit rules, direct fallbacks or TUN.
    let mut node: serde_json::Value = serde_json::from_str(&line()?).map_err(|_| "json")?;
    if !node.is_object() || !node["dialer_proxy"].is_null() {
        return Err("node");
    }
    node["name"] = "pinned".into();
    let outbound: OutboundConfig = serde_json::from_value(node).map_err(|_| "outbound")?;
    if !matches!(
        outbound,
        OutboundConfig::Http { .. }
            | OutboundConfig::Socks5 { .. }
            | OutboundConfig::Trojan { .. }
            | OutboundConfig::Shadowsocks { .. }
            | OutboundConfig::Vless { .. }
            | OutboundConfig::Vmess { .. }
    ) {
        return Err("unsupported");
    }
    // The NAS browser uses a private loopback listener in its container.
    let loopback_browser = std::env::args().nth(1).as_deref() == Some("--loopback-browser");
    let auth: InboundAuth = serde_json::from_str(&line()?).map_err(|_| "auth")?;
    if auth.username.is_empty() || auth.password.is_empty() {
        return Err("empty auth");
    }
    let config = CoreConfig {
        mode: RoutingMode::Global,
        inbound: InboundConfig {
            http_port: Some(0),
            auth: if loopback_browser { None } else { Some(auth) },
            ..Default::default()
        },
        default_proxy: outbound.name().to_owned(),
        outbounds: vec![outbound],
        rules: vec![],
        rule_sets: Default::default(),
        dns: None,
        tun: None,
        outbound_interface_index: None,
    };
    let engine = IceCoreEngine::start(config).await.map_err(|_| "start")?;
    println!("{}", engine.bound_ports().http_port.ok_or("bind")?);
    io::stdout().flush().map_err(|_| "stdout")?;
    // Parent closes the private pipe on stop or exit.
    let _ = line();
    engine.stop().await;
    Ok(())
}
