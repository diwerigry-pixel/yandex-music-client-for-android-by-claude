//! Локальный HTTP-сервер для звука на телефоне: Android WebView
//! плохо отдаёт запросы с Range через собственные схемы.

use std::time::{SystemTime, UNIX_EPOCH};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::OnceCell;

static BASE: OnceCell<String> = OnceCell::const_new();

#[tauri::command]
pub async fn stream_base() -> Result<String, String> {
    BASE.get_or_try_init(start).await.cloned()
}

async fn start() -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    // секрет в пути, чтобы другие приложения не пользовались прокси
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let secret = format!("{nanos:x}");
    let prefix = format!("/{secret}/");

    tauri::async_runtime::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((socket, _)) => {
                    let prefix = prefix.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = serve(socket, &prefix).await;
                    });
                }
                Err(_) => tokio::time::sleep(std::time::Duration::from_millis(200)).await,
            }
        }
    });

    Ok(format!("http://127.0.0.1:{port}/{secret}/"))
}

async fn serve(mut socket: TcpStream, prefix: &str) -> std::io::Result<()> {
    let mut head = Vec::new();
    let mut buf = [0u8; 2048];
    while !head.windows(4).any(|w| w == b"\r\n\r\n") {
        let read = socket.read(&mut buf).await?;
        if read == 0 || head.len() > 32 * 1024 {
            return Ok(());
        }
        head.extend_from_slice(&buf[..read]);
    }

    let text = String::from_utf8_lossy(&head);
    let path = text.split_whitespace().nth(1).unwrap_or("");
    let Some(encoded) = path.strip_prefix(prefix) else {
        return Ok(());
    };
    let range = text.lines().find_map(|line| {
        let (name, value) = line.split_once(':')?;
        name.eq_ignore_ascii_case("range")
            .then(|| value.trim().to_string())
    });

    let response = crate::proxy::fetch(crate::proxy::percent_decode(encoded), range).await;

    let mut out = format!("HTTP/1.1 {}\r\nConnection: close\r\n", response.status());
    for (name, value) in response.headers() {
        if let Ok(value) = value.to_str() {
            out.push_str(&format!("{}: {}\r\n", name.as_str(), value));
        }
    }
    out.push_str("\r\n");
    socket.write_all(out.as_bytes()).await?;
    socket.write_all(response.body()).await?;
    socket.shutdown().await
}
