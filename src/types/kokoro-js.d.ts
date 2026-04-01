declare module 'kokoro-js' {
  export class KokoroTTS {
    static from_pretrained(
      model: string,
      options?: { dtype?: string },
    ): Promise<KokoroTTS>
    generate(
      text: string,
      options?: { voice?: string },
    ): Promise<{ audio: Float32Array; sampleRate: number }>
  }
}
