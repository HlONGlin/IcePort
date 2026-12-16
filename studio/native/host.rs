use std::{
    env, fs,
    process::{Command, ExitCode},
};

// The host is registered explicitly by the local user. No command line from
// the calling site is forwarded. Node inherits Edge's framed stdio pipes.
fn main() -> ExitCode {
    let Some(dir) = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|v| v.to_owned()))
    else {
        return ExitCode::FAILURE;
    };
    let Ok(config) = fs::read_to_string(dir.join("host.txt")) else {
        return ExitCode::FAILURE;
    };
    let fields: Vec<_> = config.lines().collect();
    if fields.len() != 3 || env::args().nth(1).as_deref() != Some(fields[0]) {
        return ExitCode::FAILURE;
    }
    if Command::new(fields[1])
        .arg(fields[2])
        .status()
        .is_ok_and(|s| s.success())
    {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
