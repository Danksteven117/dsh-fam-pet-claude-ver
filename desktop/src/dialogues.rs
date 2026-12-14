use std::{
    env, fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

const LIMIT: u64 = 1024 * 1024;

#[cfg(not(test))]
fn beside(name: &str) -> Result<PathBuf, String> {
    let exe = env::current_exe().map_err(|_| "无法定位程序目录")?;
    Ok(exe.with_file_name(name))
}

#[cfg(test)]
fn beside(name: &str) -> Result<PathBuf, String> {
    Ok(env::temp_dir().join(format!("fam-test-{}-{name}", std::process::id())))
}

fn exchange(name: &str) -> Result<PathBuf, String> {
    let base = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or("找不到本机同步目录，请改用 JSON 文件")?;
    Ok(base.join("FemmeSoule").join("Exchange").join(name))
}

fn read(path: &Path) -> Result<Option<String>, String> {
    let file = match fs::File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("无法读取台词文件，请检查权限".into()),
    };
    let mut data = String::new();
    file.take(LIMIT + 1)
        .read_to_string(&mut data)
        .map_err(|_| "请使用 UTF-8 文件")?;
    if data.len() as u64 > LIMIT {
        return Err("台词文件超过 1 MB".into());
    }
    Ok(Some(data))
}

fn replace(path: &Path, text: &str) -> io::Result<()> {
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&tmp)?;
    let result = file
        .write_all(text.as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    let result = result.and_then(|_| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

#[tauri::command]
pub fn read_lines(incoming: bool) -> Result<Option<String>, String> {
    let path = if incoming {
        exchange("dsh.json")?
    } else {
        beside("lines.json")?
    };
    read(&path)
}

#[tauri::command]
pub fn write_lines(target: String, text: String, previous: Option<String>) -> Result<(), String> {
    if crate::verifying() {
        return Err("自检模式不写入台词".into());
    }
    if text.len() as u64 > LIMIT
        || serde_json::from_str::<std::collections::BTreeMap<String, Vec<String>>>(&text).is_err()
    {
        return Err("台词格式或大小不正确".into());
    }
    let path = match target.as_str() {
        "local" => {
            let path = beside("lines.json")?;
            if read(&path)? != previous {
                return Err("lines.json 已被外部修改，请重新加载后再保存".into());
            }
            path
        }
        "export" => beside("lines-export.json")?,
        "send" => {
            let path = exchange("desktop.json")?;
            fs::create_dir_all(path.parent().unwrap()).map_err(|_| "无法创建同步目录")?;
            path
        }
        _ => return Err("未知操作".into()),
    };
    replace(&path, &text).map_err(|_| "写入失败，请检查目录权限或文件占用".into())
}

#[test]
fn standalone_file_roundtrip() {
    let path = beside("lines.json").unwrap();
    assert_eq!(read_lines(false).unwrap(), None);
    write_lines("local".into(), "{}".into(), None).unwrap();
    let text = r#"{"idle":["你好"]}"#;
    write_lines("local".into(), text.into(), Some("{}".into())).unwrap();
    assert!(write_lines("local".into(), "{}".into(), Some("{}".into())).is_err());
    assert_eq!(read_lines(false).unwrap().as_deref(), Some(text));
    write_lines("export".into(), text.into(), None).unwrap();
    let exported = beside("lines-export.json").unwrap();
    assert_eq!(read(&exported).unwrap().as_deref(), Some(text));
    fs::remove_file(exported).unwrap();
    fs::remove_file(path).unwrap();
}

#[test]
fn exchange_with_dsh_in_isolated_directory() {
    let dir = env::temp_dir().join(format!("fam-dialogues-test-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    let node = |script: &str| {
        let status = std::process::Command::new("node")
            .env("LOCALAPPDATA", &dir)
            .args(["--input-type=module", "-e", script])
            .status()
            .unwrap();
        assert!(status.success());
    };
    node(
        r#"
        import {exchangeDialogues} from '../lib/dialogues.js'
        import {BUILTIN} from '../assets/src/pet/lines.js'
        await exchangeDialogues('sendLines', {...BUILTIN, idle: ['插件发送']})
    "#,
    );
    let folder = dir.join("FemmeSoule").join("Exchange");
    let incoming = folder.join("dsh.json");
    let outgoing = folder.join("desktop.json");
    let data = read(&incoming).unwrap().unwrap();
    assert!(data.contains("插件发送"));
    replace(&outgoing, &data.replace("插件发送", "桌面发送")).unwrap();
    node(
        r#"
        import {exchangeDialogues} from '../lib/dialogues.js'
        const pools = await exchangeDialogues('receiveLines')
        if (pools.idle[0] !== '桌面发送' || Object.keys(pools).length !== 21) process.exitCode = 1
    "#,
    );
    fs::remove_file(incoming).unwrap();
    fs::remove_file(outgoing).unwrap();
    fs::remove_dir(folder).unwrap();
    fs::remove_dir(dir.join("FemmeSoule")).unwrap();
    fs::remove_dir(dir).unwrap();
}
