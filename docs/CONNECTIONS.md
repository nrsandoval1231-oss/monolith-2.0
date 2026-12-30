# Connections

Open **Connections** in the navigation bar and choose **ChatGPT**, **Claude** or **Gemini**. Switch apps before you start a new question. Your notebook stays on the personal server.

## Use memories in a chat

1. Write a question, open **Choose notes** and select the memories you want.
2. Select **Review message**. Check the full text, including every numbered note.
3. Choose **Copy & open**. Check the destination account, paste into the chat and send when ready. If the browser blocks the clipboard, select and copy the text yourself and choose **Open**.

Only the chat homepage opens. The link contains no note text. Monolith checks the selected notes against the notebook again before copying. Your clipboard may be shared across devices or retained in clipboard history. Editing or deleting a note later cannot recall text already copied or shared.

## Ask ChatGPT inside Monolith

On the Windows personal installation, choose **Sign in with ChatGPT** and finish the provider's sign-in and sharing consent in the browser on that PC. An eligible account and a local personal, noncommercial project are required. If this option is unavailable you can still copy a reviewed message. After review, choose a model and **Send to ChatGPT**. This uses your [ChatGPT plan usage allowance](https://chatgpt.com/settings/usage). A response stays in the dialog unless you choose **Review as a note** and save it.

The local server uses the [Sign in with ChatGPT DevKit](../vendor/siwc/README.md). It stores the connection under the Windows user's home directory in `.config/monolith.personal`, protected with current-user DPAPI. Use **Disconnect** to remove the credentials. If remote revocation cannot be confirmed, remove Monolith in ChatGPT Settings too. Reconnect after moving to another PC. This feature does not change the notebook's background AI settings or configure any API keys.

The [OpenAI integration](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt) grants no chat history access. [Anthropic's subscription rules](https://code.claude.com/docs/en/legal-and-compliance) and [Gemini API billing](https://ai.google.dev/gemini-api/docs/billing) differ from ChatGPT plan sharing. Monolith opens those chats for you to paste into. It does not sign in on your behalf, sync history, or expose a public notebook endpoint.

## Save a conversation

Choose **Import a chat** and paste a transcript, or open a ZIP, JSON, Markdown or text file up to 32 MB. For larger archives, extract a smaller JSON file or paste an excerpt. Pick a conversation and edit the preview to fit the 10,000-character note limit. Include speaker names so quoted AI responses stay distinguishable from your writing.

- [ChatGPT exports](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) use the visible branch of conversations JSON.
- [Claude exports](https://support.claude.com/en/articles/9450526-export-your-claude-data) use text messages in conversations JSON.
- [Gemini exports](https://support.google.com/gemini/answer/16920332?hl=en) use prompts in Google Takeout My Activity JSON. Paste the chat to include replies.

Monolith reads the file in this browser. Only **Save as note** writes the reviewed text to the notebook. Saved text follows the notebook's existing processing settings, including any enabled paid processing. The original archive stays on your device. Unsaved conversation edits are held in memory only. Save before leaving or reloading.

**Sources · GitHub** still opens the existing GitHub source controls.
