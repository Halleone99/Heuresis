# Catalogue archive — Google Drive backup with its own connection

> Since January 2027 the exchange runs without this set-up, in both directions, through Ordo's Google script: see [DOCUMENTS_DRIVE.md](DOCUMENTS_DRIVE.md), which also tells AI assistants how to file a document. The secrets below were never set; they remain possible, and only make the copy of an upload immediate.

Saved files remain in the existing private Supabase bucket. The archive adds optional folder labels, a PDF preview and a small Drive icon. A coloured icon means a server-confirmed copy; grey means not confirmed (click to retry). This backup never renames or deletes files in Google Drive. Existing files are unchanged and can be copied individually.

## Deployment and configuration

1. Apply the archive receipt migration after the existing saved-files migration. Deploy the edge function `heuresis-drive-backup` with JWT verification enabled.
2. In Google Cloud, enable the Drive API and configure an OAuth client for the account that will own backups. Request only `https://www.googleapis.com/auth/drive.file` and offline access. Obtain a refresh token through a secure OAuth flow using that client; do not paste it into chat or GitHub. Google OAuth testing-mode refresh tokens can expire after seven days; configure the consent screen appropriately for durable use.
3. Create a dedicated backup folder using that same OAuth application's Drive API access (or select it using a supported Drive Picker flow so drive.file grants access). Record the folder ID.
4. In Supabase Edge Function Secrets set HEURESIS_DRIVE_OWNER (the authorised Heuresis auth user UUID), HEURESIS_DRIVE_CLIENT_ID, HEURESIS_DRIVE_CLIENT_SECRET, HEURESIS_DRIVE_REFRESH_TOKEN, HEURESIS_DRIVE_FOLDER_ID. Never expose them in VITE variables. Do not configure this for an account other than the owner's.
5. Upload a small test PDF. Check the icon turns coloured, open the independent Drive copy, compare content, reload Heuresis, and confirm the icon remains coloured. Retry should not duplicate files. Deleting the Heuresis test copy must leave Drive intact.

The backup is attempted automatically after each successful upload while the app is open. If interrupted or unavailable, the original is safe and the grey badge permits manual retry. With Ordo's script connected, whatever is still waiting is copied within about five minutes. Drive files retain the original filename and are all copied into the dedicated folder; archive folder labels are local to Heuresis.

Assistants file documents through Google Drive ([DOCUMENTS_DRIVE.md](DOCUMENTS_DRIVE.md)). Never embed a service-role key or refresh token in an assistant.

Google documentation: https://developers.google.com/workspace/drive/api/guides/manage-uploads and https://developers.google.com/workspace/drive/api/guides/api-specific-auth.
