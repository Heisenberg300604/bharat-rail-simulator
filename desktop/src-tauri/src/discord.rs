use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use std::sync::Mutex;

const DEFAULT_DISCORD_APP_ID: &str = "";

pub struct DiscordState {
    client: Mutex<Option<DiscordIpcClient>>,
}

impl DiscordState {
    pub fn new() -> Self {
        Self {
            client: Mutex::new(None),
        }
    }

    pub fn update(&self, details: &str, status: &str) {
        let app_id = option_env!("DISCORD_CLIENT_ID").unwrap_or(DEFAULT_DISCORD_APP_ID);
        if app_id.is_empty() {
            return;
        }

        let Ok(mut guard) = self.client.lock() else {
            return;
        };

        if guard.is_none() {
            let Ok(mut client) = DiscordIpcClient::new(app_id) else {
                return;
            };
            if client.connect().is_err() {
                return;
            }
            *guard = Some(client);
        }

        if let Some(client) = guard.as_mut() {
            let payload = activity::Activity::new()
                .details(details)
                .state(status);

            if client.set_activity(payload).is_err() {
                // Drop stale connection so a future update can reconnect if Discord restarts.
                *guard = None;
            }
        }
    }
}
