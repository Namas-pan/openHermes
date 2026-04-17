/** Channel adapter barrel export.
 *
 * All platform adapters re-exported from a single entry point.
 */

// Base types
export { BaseChannelAdapter } from "./base.js";
export type { ChannelAdapter, ChannelMessage, ChannelReply, ChannelConfig, ChannelEvent, ChannelEventHandler } from "./base.js";

// Registry
export { ChannelRegistry } from "./registry.js";

// Platform adapters
export { TelegramAdapter } from "./telegram.js";
export type { TelegramConfig } from "./telegram.js";

export { DiscordAdapter } from "./discord.js";
export type { DiscordConfig } from "./discord.js";

export { SlackAdapter } from "./slack.js";
export type { SlackConfig } from "./slack.js";

export { WhatsAppAdapter } from "./whatsapp.js";
export type { WhatsAppConfig } from "./whatsapp.js";

export { WeChatAdapter } from "./wechat.js";
export type { WeChatConfig } from "./wechat.js";

export { WeComAdapter } from "./wecom.js";
export type { WeComConfig } from "./wecom.js";

export { DingTalkAdapter } from "./dingtalk.js";
export type { DingTalkConfig } from "./dingtalk.js";

export { FeishuAdapter } from "./feishu.js";
export type { FeishuConfig } from "./feishu.js";

export { LineAdapter } from "./line.js";
export type { LineConfig } from "./line.js";

export { KakaoTalkAdapter } from "./kakaotalk.js";
export type { KakaoTalkConfig } from "./kakaotalk.js";

export { MatrixAdapter } from "./matrix.js";
export type { MatrixConfig } from "./matrix.js";

export { IrcAdapter } from "./irc.js";
export type { IrcConfig } from "./irc.js";

export { EmailAdapter } from "./email.js";
export type { EmailConfig } from "./email.js";

export { SmsAdapter } from "./sms.js";
export type { SmsConfig } from "./sms.js";

export { WebSocketAdapter } from "./websocket.js";
export type { WebSocketConfig } from "./websocket.js";

export { MattermostAdapter } from "./mattermost.js";
export type { MattermostConfig } from "./mattermost.js";

export { RocketChatAdapter } from "./rocketchat.js";
export type { RocketChatConfig } from "./rocketchat.js";

export { TeamsAdapter } from "./teams.js";
export type { TeamsConfig } from "./teams.js";

export { GoogleChatAdapter } from "./google-chat.js";
export type { GoogleChatConfig } from "./google-chat.js";

export { ZendeskAdapter } from "./zendesk.js";
export type { ZendeskConfig } from "./zendesk.js";

export { WebhookChannel } from "./webhook.js";
