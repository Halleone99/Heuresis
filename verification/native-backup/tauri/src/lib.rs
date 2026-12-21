use std::path::PathBuf;
pub use tauri_macros::command;

pub struct AppHandle(pub PathBuf);
pub struct Paths(PathBuf);
impl Paths { pub fn document_dir(&self) -> Result<PathBuf, String> { Ok(self.0.clone()) } }
pub trait Manager { fn path(&self) -> Paths; }
impl Manager for AppHandle { fn path(&self) -> Paths { Paths(self.0.clone()) } }
