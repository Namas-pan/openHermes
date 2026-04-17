/** Device node interface — native device capabilities abstraction.
 *
 * Provides a unified API for device features: camera, screen, location,
 * notifications, files, audio. Each platform implements DeviceProvider.
 *
 * Supported platforms: macOS, iOS, Android, Web (fallback)
 */

export type DevicePlatform = "macos" | "ios" | "android" | "web";

export interface DeviceInfo {
  platform: DevicePlatform;
  model: string;
  osVersion: string;
  batteryLevel?: number;
  isCharging?: boolean;
  screen: { width: number; height: number; scale: number };
  locale: string;
  timezone: string;
}

export interface CameraOptions {
  /** Use front (selfie) or back camera */
  facing?: "front" | "back";
  /** Image quality 0-1 */
  quality?: number;
  /** Maximum width */
  maxWidth?: number;
  /** Maximum height */
  maxHeight?: number;
}

export interface CameraResult {
  /** Base64-encoded image data */
  data: string;
  /** MIME type */
  mimeType: string;
  width: number;
  height: number;
}

export interface LocationResult {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number;
  timestamp: number;
}

export interface NotificationOptions {
  title: string;
  body: string;
  subtitle?: string;
  sound?: string;
  badge?: number;
  category?: string;
  actions?: Array<{ id: string; title: string }>;
}

export interface ScreenCapture {
  data: string; // base64 PNG
  width: number;
  height: number;
}

export interface AudioRecording {
  data: Buffer;
  duration: number;
  format: "wav" | "aac" | "ogg";
  sampleRate: number;
}

/** Device provider interface — implemented per platform. */
export interface DeviceProvider {
  readonly platform: DevicePlatform;

  /** Get device information. */
  getDeviceInfo(): Promise<DeviceInfo>;

  // Camera
  isCameraAvailable(): Promise<boolean>;
  capturePhoto(options?: CameraOptions): Promise<CameraResult>;

  // Screen
  captureScreen(): Promise<ScreenCapture>;

  // Location
  getCurrentLocation(): Promise<LocationResult>;

  // Notifications
  requestNotificationPermission(): Promise<boolean>;
  sendNotification(options: NotificationOptions): Promise<void>;

  // Files
  readFile(path: string): Promise<Buffer>;
  writeFile(path: string, data: Buffer): Promise<void>;
  listFiles(directory: string): Promise<string[]>;

  // Audio
  startRecording(options?: { format?: string; sampleRate?: number }): Promise<void>;
  stopRecording(): Promise<AudioRecording>;
  playAudio(data: Buffer, format: string): Promise<void>;

  // Clipboard
  getClipboardText(): Promise<string>;
  setClipboardText(text: string): Promise<void>;
}

/** Fallback web device provider — browser APIs via dynamic access.
 *  Uses runtime feature detection to avoid DOM type dependencies.
 */
export class WebDeviceProvider implements DeviceProvider {
  readonly platform: DevicePlatform = "web";

  async getDeviceInfo(): Promise<DeviceInfo> {
    const nav = globalThis as any;
    return {
      platform: "web",
      model: nav.navigator?.userAgent ?? "unknown",
      osVersion: nav.navigator?.platform ?? "unknown",
      screen: { width: 1920, height: 1080, scale: 1 },
      locale: nav.navigator?.language ?? "en",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  async isCameraAvailable(): Promise<boolean> { return false; }
  async capturePhoto(): Promise<CameraResult> { throw new Error("Camera requires browser runtime"); }
  async captureScreen(): Promise<ScreenCapture> { throw new Error("Screen capture requires browser runtime"); }
  async getCurrentLocation(): Promise<LocationResult> { throw new Error("Location requires browser runtime"); }

  async requestNotificationPermission(): Promise<boolean> { return false; }
  async sendNotification(): Promise<void> { /* No-op in server */ }

  async readFile(): Promise<Buffer> { throw new Error("File access requires browser runtime"); }
  async writeFile(): Promise<void> { throw new Error("File access requires browser runtime"); }
  async listFiles(): Promise<string[]> { throw new Error("File listing requires browser runtime"); }
  async startRecording(): Promise<void> { throw new Error("Recording requires browser runtime"); }
  async stopRecording(): Promise<AudioRecording> { throw new Error("No recording"); }
  async playAudio(): Promise<void> { throw new Error("Audio requires browser runtime"); }
  async getClipboardText(): Promise<string> { return ""; }
  async setClipboardText(): Promise<void> { /* No-op */ }
}

/** Node.js device provider — server-side native bindings. */
export class NodeDeviceProvider implements DeviceProvider {
  readonly platform: DevicePlatform;
  private recordingData: Buffer[] = [];

  constructor(platform: DevicePlatform = "macos") {
    this.platform = platform;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const os = await import("node:os");
    return {
      platform: this.platform,
      model: os.hostname(),
      osVersion: os.release(),
      screen: { width: 1920, height: 1080, scale: 1 },
      locale: process.env.LANG?.split(".")[0] ?? "en_US",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  async isCameraAvailable(): Promise<boolean> {
    // Check for camera devices via system commands
    try {
      const { execFile } = await import("node:child_process");
      const prom = (cmd: string, args: string[]) => new Promise<string>((resolve, reject) => {
        execFile(cmd, args, { timeout: 5000 }, (err, stdout) => err ? reject(err) : resolve(stdout));
      });
      if (this.platform === "macos") {
        const result = await prom("system_profiler", ["SPCameraDataType"]);
        return result.includes("Camera");
      }
      return false;
    } catch {
      return false;
    }
  }

  async capturePhoto(): Promise<CameraResult> {
    throw new Error("Camera capture requires native module. Use 'imagesnap' on macOS.");
  }

  async captureScreen(): Promise<ScreenCapture> {
    const { execFile } = await import("node:child_process");
    const prom = (cmd: string, args: string[]) => new Promise<string>((resolve, reject) => {
      execFile(cmd, args, { timeout: 10000 }, (err, stdout) => err ? reject(err) : resolve(stdout));
    });

    if (this.platform === "macos") {
      // Use screencapture on macOS
      await prom("screencapture", ["-x", "/tmp/oh-screenshot.png"]);
      const fs = await import("node:fs");
      const data = fs.readFileSync("/tmp/oh-screenshot.png");
      fs.unlinkSync("/tmp/oh-screenshot.png");
      return {
        data: data.toString("base64"),
        width: 1920,
        height: 1080,
      };
    }
    throw new Error("Screen capture not supported on this platform");
  }

  async getCurrentLocation(): Promise<LocationResult> {
    throw new Error("Location services require native module");
  }

  async requestNotificationPermission(): Promise<boolean> {
    return false; // No notification system in Node.js by default
  }

  async sendNotification(options: NotificationOptions): Promise<void> {
    // Try terminal-notifier on macOS
    if (this.platform === "macos") {
      const { execFile } = await import("node:child_process");
      const prom = (cmd: string, args: string[]) => new Promise<void>((resolve, reject) => {
        execFile(cmd, args, { timeout: 5000 }, (err) => err ? reject(err) : resolve());
      });
      try {
        await prom("terminal-notifier", ["-title", options.title, "-message", options.body]);
      } catch {
        // terminal-notifier not installed
      }
    }
  }

  async readFile(path: string): Promise<Buffer> {
    const { readFile } = await import("node:fs/promises");
    return readFile(path) as Promise<Buffer>;
  }

  async writeFile(path: string, data: Buffer): Promise<void> {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path, data);
  }

  async listFiles(directory: string): Promise<string[]> {
    const fs = await import("node:fs");
    return fs.readdirSync(directory);
  }

  async startRecording(): Promise<void> {
    this.recordingData = [];
  }

  async stopRecording(): Promise<AudioRecording> {
    const data = Buffer.concat(this.recordingData);
    this.recordingData = [];
    return { data, duration: 0, format: "wav", sampleRate: 44100 };
  }

  async playAudio(data: Buffer, _format: string): Promise<void> {
    if (this.platform === "macos") {
      const { execFile } = await import("node:child_process");
      const { writeFileSync, unlinkSync } = await import("node:fs");
      const tmpPath = `/tmp/oh-audio-${Date.now()}.wav`;
      writeFileSync(tmpPath, data);
      const prom = (cmd: string, args: string[]) => new Promise<void>((resolve, reject) => {
        execFile(cmd, args, { timeout: 30000 }, (err) => err ? reject(err) : resolve());
      });
      await prom("afplay", [tmpPath]);
      unlinkSync(tmpPath);
    }
  }

  async getClipboardText(): Promise<string> {
    if (this.platform === "macos") {
      const { execFile } = await import("node:child_process");
      return new Promise((resolve) => {
        execFile("pbpaste", [], { timeout: 5000 }, (err, stdout) => resolve(err ? "" : stdout));
      });
    }
    return "";
  }

  async setClipboardText(text: string): Promise<void> {
    if (this.platform === "macos") {
      const { execFile } = await import("node:child_process");
      const proc = execFile("pbcopy", [], { timeout: 5000 });
      proc.stdin?.write(text);
      proc.stdin?.end();
    }
  }
}

/** Get the appropriate device provider for the current platform. */
export function createDeviceProvider(platform?: DevicePlatform): DeviceProvider {
  if (typeof (globalThis as any).window !== "undefined") {
    return new WebDeviceProvider();
  }
  return new NodeDeviceProvider(platform ?? "macos");
}
