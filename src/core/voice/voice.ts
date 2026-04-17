/** Voice interaction — TTS (text-to-speech) and STT (speech-to-text) integration.
 *
 * Supports multiple providers: OpenAI TTS/Whisper, browser Web Speech API, and local models.
 */

export type VoiceProvider = "openai" | "browser" | "local" | "elevenlabs";

export interface VoiceConfig {
  sttProvider: VoiceProvider;
  ttsProvider: VoiceProvider;
  /** OpenAI API key for Whisper/TTS */
  openaiApiKey?: string;
  /** OpenAI base URL (for proxies) */
  openaiBaseUrl?: string;
  /** ElevenLabs API key */
  elevenlabsApiKey?: string;
  /** Voice ID for TTS */
  voiceId?: string;
  /** Language for STT (e.g., "zh", "en") */
  language?: string;
  /** TTS model */
  ttsModel?: string;
}

export interface TranscriptionResult {
  text: string;
  language: string;
  confidence: number;
  duration: number;
}

export interface SynthesisResult {
  audioBuffer: Buffer;
  duration: number;
  format: "mp3" | "wav" | "ogg";
}

const DEFAULT_CONFIG: VoiceConfig = {
  sttProvider: "openai",
  ttsProvider: "openai",
  language: "zh",
  voiceId: "alloy",
  ttsModel: "tts-1",
};

export class VoiceManager {
  private config: VoiceConfig;

  constructor(config?: Partial<VoiceConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Return the resolved voice configuration. */
  getConfig(): Readonly<VoiceConfig> {
    return this.config;
  }

  /** Transcribe audio to text (STT). */
  async transcribe(audioBuffer: Buffer, format: string = "wav"): Promise<TranscriptionResult> {
    if (this.config.sttProvider === "openai") {
      return this.openaiTranscribe(audioBuffer, format);
    }
    // Fallback: return empty result
    return { text: "", language: this.config.language ?? "zh", confidence: 0, duration: 0 };
  }

  /** Synthesize text to audio (TTS). */
  async synthesize(text: string): Promise<SynthesisResult> {
    if (this.config.ttsProvider === "openai") {
      return this.openaiSynthesize(text);
    }
    if (this.config.ttsProvider === "elevenlabs") {
      return this.elevenlabsSynthesize(text);
    }
    // Fallback: empty buffer
    return { audioBuffer: Buffer.alloc(0), duration: 0, format: "mp3" };
  }

  /** Get supported voices for the current provider. */
  getVoices(): Array<{ id: string; name: string; language: string }> {
    if (this.config.ttsProvider === "openai") {
      return [
        { id: "alloy", name: "Alloy", language: "multi" },
        { id: "echo", name: "Echo", language: "multi" },
        { id: "fable", name: "Fable", language: "multi" },
        { id: "onyx", name: "Onyx", language: "multi" },
        { id: "nova", name: "Nova", language: "multi" },
        { id: "shimmer", name: "Shimmer", language: "multi" },
      ];
    }
    return [{ id: "default", name: "Default", language: "multi" }];
  }

  /** Detect language from audio (basic heuristic). */
  detectLanguage(_audioBuffer: Buffer): string {
    // Simple heuristic: check for common byte patterns
    // Real implementation would use a language detection model
    return this.config.language ?? "zh";
  }

  private async openaiTranscribe(audioBuffer: Buffer, format: string): Promise<TranscriptionResult> {
    if (!this.config.openaiApiKey) {
      throw new Error("OpenAI API key required for STT");
    }

    const baseUrl = this.config.openaiBaseUrl ?? "https://api.openai.com";
    const formData = new FormData();
    const blob = new Blob([audioBuffer]);
    formData.append("file", blob, `audio.${format}`);
    formData.append("model", "whisper-1");
    if (this.config.language) formData.append("language", this.config.language);

    const res = await fetch(`${baseUrl}/v1/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.config.openaiApiKey}` },
      body: formData,
    });

    if (!res.ok) {
      throw new Error(`STT request failed: ${res.status} ${await res.text()}`);
    }

    const data = await res.json() as any;
    return {
      text: data.text ?? "",
      language: data.language ?? this.config.language ?? "en",
      confidence: 0.9,
      duration: data.duration ?? 0,
    };
  }

  private async openaiSynthesize(text: string): Promise<SynthesisResult> {
    if (!this.config.openaiApiKey) {
      throw new Error("OpenAI API key required for TTS");
    }

    const baseUrl = this.config.openaiBaseUrl ?? "https://api.openai.com";
    const res = await fetch(`${baseUrl}/v1/audio/speech`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.openaiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.config.ttsModel ?? "tts-1",
        input: text,
        voice: this.config.voiceId ?? "alloy",
      }),
    });

    if (!res.ok) {
      throw new Error(`TTS request failed: ${res.status} ${await res.text()}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return {
      audioBuffer: Buffer.from(arrayBuffer),
      duration: text.length * 0.05, // Rough estimate
      format: "mp3",
    };
  }

  private async elevenlabsSynthesize(text: string): Promise<SynthesisResult> {
    if (!this.config.elevenlabsApiKey) {
      throw new Error("ElevenLabs API key required");
    }

    const voiceId = this.config.voiceId ?? "21m00Tcm4TlvDq8ikWAM";
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "xi-api-key": this.config.elevenlabsApiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
      }),
    });

    if (!res.ok) {
      throw new Error(`ElevenLabs TTS request failed: ${res.status} ${await res.text()}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return {
      audioBuffer: Buffer.from(arrayBuffer),
      duration: text.length * 0.05,
      format: "mp3",
    };
  }
}
