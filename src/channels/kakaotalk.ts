/** KakaoTalk adapter — via Kakao i Open Builder / Skill API.
 *
 * Uses Kakao i chatbot API for receiving and sending messages.
 */

import { BaseChannelAdapter, type ChannelMessage, type ChannelReply, type ChannelEventHandler } from "./base.js";

export interface KakaoTalkConfig {
  appId: string;
  appKey?: string;
}

export class KakaoTalkAdapter extends BaseChannelAdapter {
  readonly platform = "kakaotalk";

  constructor(config: KakaoTalkConfig, channelId?: string) {
    super();
    this._id = channelId ?? `kakaotalk-${config.appId}`;
  }

  private _id: string;
  get id(): string { return this._id; }

  async start(handler: ChannelEventHandler): Promise<void> {
    this.handler = handler;
    this.connected = true;
    this.emit({ type: "connected" });
  }

  async stop(): Promise<void> {
    this.connected = false;
    this.emit({ type: "disconnected" });
  }

  async reply(_originalMessage: ChannelMessage, _reply: ChannelReply): Promise<void> {
    // KakaoTalk bot responses are returned in the webhook response body
    // For proactive messages, use the KakaoTalk API
    // This is handled by formatSkillPayload
  }

  /** Parse incoming KakaoTalk skill request (callback). */
  handleCallback(payload: any): ChannelMessage | null {
    const userRequest = payload?.userRequest;
    if (!userRequest) return null;

    const utterance = userRequest.utterance ?? "";
    if (!utterance) return null;

    return {
      id: userRequest.user?.userProperties?.plusfriendUserKey ?? `kt_${Date.now()}`,
      userId: userRequest.user?.id ?? "unknown",
      content: utterance,
      metadata: {
        channelId: this.id,
        callbackUrl: userRequest.callbackUrl,
      },
      timestamp: new Date(userRequest.requestAt ?? Date.now()),
    };
  }

  /** Format response payload for KakaoTalk skill API. */
  static formatResponse(text: string): object {
    return {
      version: "2.0",
      template: {
        outputs: [
          {
            simpleText: { text },
          },
        ],
      },
    };
  }
}
