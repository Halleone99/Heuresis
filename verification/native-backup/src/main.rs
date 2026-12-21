//! native-backup <documents folder> <command>   arguments as JSON on standard input
#[path = "../../../src-tauri/src/local_backup.rs"]
mod local_backup;
use serde_json::{from_reader, from_value, json, Value};

fn run(command: &str, folder: &str, args: Value) -> Result<Value, String> {
    let app = tauri::AppHandle(folder.into());
    let text = |name: &str| args.get(name).and_then(Value::as_str).map(str::to_string).ok_or(format!("Missing {name}"));
    let (user, day) = (text("userId")?, text("day")?);
    match command {
        "local_backup_status" => local_backup::local_backup_status(app, user, day),
        "local_backup_begin" => local_backup::local_backup_begin(app, user, day, args["snapshot"].clone()).map(|_| Value::Null),
        "local_backup_media_chunk" => local_backup::local_backup_media_chunk(app, user, day, text("mediaPath")?,
            args["offset"].as_u64().ok_or("Missing offset")?, from_value(args["bytes"].clone()).map_err(|e| e.to_string())?).map(|_| Value::Null),
        "local_backup_finish" => local_backup::local_backup_finish(app, user, day).map(|path| json!(path)),
        _ => Err(format!("Unknown command {command}")),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match from_reader(std::io::stdin()).map_err(|e| e.to_string()).and_then(|input| run(&args[2], &args[1], input)) {
        Ok(value) => println!("{value}"),
        Err(error) => { eprint!("{error}"); std::process::exit(1) }
    }
}
