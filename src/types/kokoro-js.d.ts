declare module 'kokoro-js' {
  export class Kokoro {
    constructor(model: string)
    generate(
      text: string,
      options?: { voice?: string },
    ): Promise<{ audio: Float32Array; sampleRate: number }>
  }
}
