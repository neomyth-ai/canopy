use std::env;
use std::path::PathBuf;
use std::process::{exit, Command, Stdio};

fn main() {
    let raw_args: Vec<String> = env::args().skip(1).collect();
    let self_exe = env::current_exe().unwrap_or_else(|_| PathBuf::from("canopy-cli.exe"));
    let dir = self_exe
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let gui_exe = dir.join("Canopy.exe");

    let mut forward_args: Vec<String> = Vec::with_capacity(raw_args.len() + 1);
    match raw_args.first().map(|s| s.as_str()) {
        Some("--mcp") | Some("mcp") | Some("--cli") | Some("cli") | Some("--selftest") => {
            forward_args.extend(raw_args);
        }
        None => {
            forward_args.push("--cli".to_string());
            forward_args.push("help".to_string());
        }
        _ => {
            forward_args.push("--cli".to_string());
            forward_args.extend(raw_args);
        }
    }

    let status = Command::new(&gui_exe)
        .args(&forward_args)
        .stdin(Stdio::inherit())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .status();

    match status {
        Ok(st) => exit(st.code().unwrap_or(0)),
        Err(e) => {
            eprintln!("{{\"ok\":false,\"error\":\"Failed launching {}: {}\"}}", gui_exe.display(), e);
            exit(1);
        }
    }
}
