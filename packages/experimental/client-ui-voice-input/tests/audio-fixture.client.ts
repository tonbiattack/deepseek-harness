/** Controlled browser audio devices with real Recording ownership and conversion. */
import { vi } from 'vitest'
import { Recording } from '../src/client/audio.ts'

/**
 * Install per-test audio devices; callers restore globals and release acquired recordings.
 * @param options - device failures or an empty final recording.
 * @returns the recording, device controls, and resource observations.
 */
export function captureFixture(options: {
  empty?: boolean
  recorderError?: boolean
  constructError?: boolean
  enumerateDevices?: () => Promise<readonly MediaDeviceInfo[]>
  labels?: readonly string[]
} = {}) {
  const close = vi.fn(async () => {}), disposed = vi.fn()
  const decoding = vi.fn(async (_data: ArrayBuffer) => ({ duration: 2 }))
  const rendering = vi.fn(async () => ({ getChannelData: () => new Float32Array([0.5, -0.5]) }))
  let failRecorder: () => void
  class Recorder {
    state = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable?: (event: { data: Blob }) => void
    onstop?: () => void
    onerror?: () => void
    constructor() {
      if (options.constructError) throw new Error('recorder unavailable')
      failRecorder = () => { this.onerror!() }
    }
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob() })
        if (!options.empty) this.ondataavailable?.({ data: new Blob(['final audio']) })
        if (options.recorderError) this.onerror?.()
        else this.onstop?.()
      })
    }
  }
  const offline = vi.fn(function Offline(_channels: number, _frames: number, _rate: number) {
    return { destination: {}, createBufferSource: () => ({ buffer: null, connect() {}, start() {} }), startRendering: rendering }
  })
  const signals = (options.labels ?? ['Fixture microphone']).map((label) => {
    const stop = vi.fn()
    const audioTrack = Object.assign(new EventTarget(), { stop, label,
      getSettings: (): MediaTrackSettings => ({ groupId: 'fixture-input' }) })
    return { audioTrack, stop, stream: { getTracks: () => [audioTrack], getAudioTracks: () => [audioTrack] } }
  })
  let acquisition = 0
  const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => {
    const chosen = signals[Math.min(acquisition++, signals.length - 1)]!
    return chosen.stream
  })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia,
    ...(options.enumerateDevices ? { enumerateDevices: options.enumerateDevices } : {}) } })
  vi.stubGlobal('MediaRecorder', Recorder)
  vi.stubGlobal('AudioContext', function Audio() { return { state: 'running', close, decodeAudioData: decoding,
    createMediaStreamSource: () => ({ connect: vi.fn() }),
    createAnalyser: () => ({ fftSize: 256, getFloatTimeDomainData: (buffer: Float32Array) => { buffer.fill(0.25) } }),
  } })
  vi.stubGlobal('OfflineAudioContext', offline)
  const first = signals[0]!
  return { recording: new Recording(disposed), getUserMedia, stream: first.stream, track: first.audioTrack,
    streams: signals.map(signal => signal.stream), trackStop: first.stop, stops: signals.map(signal => signal.stop),
    close, disposed, decoding, rendering, offline,
    failRecorder: () => { failRecorder() } }
}
