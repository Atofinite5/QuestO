import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { ApiService } from '../../services/api';
import { QuestoLoader } from './Loading';
import { canRecordWav, startWavRecorder, WavRecorder } from '../../lib/wavRecorder';

interface VoiceMicButtonProps {
  onTranscript: (text: string) => void;
  /** Kept for existing callers; the server no longer sends it to Whisper (prompts make Whisper skip speech). */
  promptHint?: string;
  className?: string;
  size?: 'xs' | 'sm';
  label?: string;
  /** ISO-639-1 code Whisper should transcribe in, or 'auto'. */
  language?: string;
}

/** Long enough for any email; keeps the upload (≈ 1.9 MB/min as 16 kHz WAV) inside the server's 25 MB limit. */
const MAX_SECONDS = 300;

let audioLive: Promise<boolean> | null = null;
/** Whether the backend has Whisper (Groq) configured; asked once per page load. */
function serverHasWhisper(): Promise<boolean> {
  audioLive ||= ApiService.getAiStatus().then((s) => Boolean(s?.isAudioLive)).catch(() => false);
  return audioLive;
}

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the recording'));
    reader.readAsDataURL(blob);
  });

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * Click to dictate, click again to stop. The recording is sent as 16 kHz WAV to /api/ai/transcribe, where it is
 * segmented on pauses and transcribed by whisper-large-v3 (see backend dictationPipeline.ts).
 * The browser's own speech recogniser is used only when the server has no Whisper key.
 */
export const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  onTranscript,
  promptHint,
  className = '',
  size = 'xs',
  label,
  language = 'en',
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [errorTip, setErrorTip] = useState<string | null>(null);
  const [lastInfo, setLastInfo] = useState<string | null>(null);
  const wavRef = useRef<WavRecorder | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const stopRef = useRef<() => void>(() => undefined);

  const clearTimer = () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
  };

  useEffect(() => {
    void serverHasWhisper();
    return () => {
      clearTimer();
      try { recognitionRef.current?.stop?.(); } catch { /* ignore */ }
      wavRef.current?.cancel();
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
      } catch { /* ignore */ }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startTimer = () => {
    const started = Date.now();
    setElapsed(0);
    clearTimer();
    timerRef.current = window.setInterval(() => {
      const s = (Date.now() - started) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS) stopRef.current();
    }, 250);
  };

  const sendToWhisper = async (blob: Blob, fileName: string) => {
    setIsTranscribing(true);
    try {
      const res = await ApiService.transcribeAudio({
        audioBase64: await blobToBase64(blob),
        mimeType: blob.type || 'audio/wav',
        fileName,
        language,
        prompt: promptHint,
      });
      const text = res.text?.trim();
      if (!text) {
        setErrorTip('No speech was heard. Check the microphone and try again.');
        return;
      }
      onTranscript(text);
      const info = [
        res.corrected?.length ? `Names matched to your team: ${res.corrected.map((c) => `${c.from} → ${c.to}`).join(', ')}` : '',
        res.uncertain?.length ? `Unclear audio, worth checking: “${res.uncertain.map((u) => u.text).join('”, “').slice(0, 160)}”` : '',
      ].filter(Boolean).join('. ');
      setLastInfo(info || null);
    } catch (err) {
      setErrorTip(err instanceof Error ? err.message : 'Transcription failed');
    } finally {
      setIsTranscribing(false);
    }
  };

  const startWhisperRecording = async () => {
    const rec = await startWavRecorder();
    wavRef.current = rec;
    stopRef.current = () => {
      const r = wavRef.current;
      if (!r) return;
      wavRef.current = null;
      clearTimer();
      setIsRecording(false);
      void r.stop().then(({ blob, seconds }) => {
        if (seconds < 0.4) { setErrorTip('That was too short to transcribe.'); return; }
        return sendToWhisper(blob, 'dictation.wav');
      }).catch((err) => setErrorTip(err instanceof Error ? err.message : 'Recording failed'));
    };
    setIsRecording(true);
    startTimer();
  };

  const startNativeRecognition = (SpeechRec: any) => {
    const rec = new SpeechRec();
    rec.lang = language === 'auto' ? navigator.language || 'en-US' : language === 'en' ? 'en-US' : language;
    rec.interimResults = false;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    rec.onresult = (ev: any) => {
      const transcript = Array.from(ev.results || []).slice(ev.resultIndex || 0)
        .map((r: any) => r?.[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) onTranscript(transcript);
    };
    rec.onerror = (ev: any) => {
      setErrorTip(ev?.error === 'not-allowed' ? 'Microphone permission denied.' : `Voice error: ${ev?.error || 'unavailable'}`);
      clearTimer();
      setIsRecording(false);
    };
    rec.onend = () => { clearTimer(); setIsRecording(false); };
    recognitionRef.current = rec;
    stopRef.current = () => { try { rec.stop(); } catch { /* ignore */ } };
    rec.start();
    setIsRecording(true);
    startTimer();
  };

  const startCompressedRecording = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    const recorder = new MediaRecorder(stream);
    chunksRef.current = [];
    recorder.ondataavailable = (ev) => { if (ev.data.size > 0) chunksRef.current.push(ev.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      if (blob.size > 0) void sendToWhisper(blob, 'dictation.webm');
    };
    recorderRef.current = recorder;
    stopRef.current = () => { clearTimer(); setIsRecording(false); if (recorder.state !== 'inactive') recorder.stop(); };
    recorder.start();
    setIsRecording(true);
    startTimer();
  };

  const handleToggle = async () => {
    setErrorTip(null);
    if (isTranscribing) return;
    if (isRecording) { stopRef.current(); return; }
    setLastInfo(null);

    try {
      const whisper = await serverHasWhisper();
      if (whisper && canRecordWav()) return await startWhisperRecording();
      const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!whisper && SpeechRec) return startNativeRecognition(SpeechRec);
      if (whisper && typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices)) return await startCompressedRecording();
      setErrorTip(whisper ? 'Microphone recording is not supported in this browser.' : 'Voice dictation is not set up: add GROQ_API_KEY on the server.');
    } catch (err) {
      const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      setErrorTip(denied ? 'Microphone permission denied.' : err instanceof Error ? err.message : 'Microphone unavailable.');
      setIsRecording(false);
      clearTimer();
    }
  };

  const iconCls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-3 h-3';

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      disabled={isTranscribing}
      title={
        errorTip ||
        (isTranscribing
          ? 'Transcribing with Whisper…'
          : isRecording
          ? `Recording ${mmss(elapsed)} — click to stop (stops by itself at ${mmss(MAX_SECONDS)})`
          : lastInfo || 'Voice dictation')
      }
      aria-label={isRecording ? 'Stop recording' : 'Start voice dictation'}
      className={`inline-flex items-center gap-1 rounded-full border transition-all cursor-pointer disabled:opacity-50 ${
        label || isRecording ? 'px-2.5 py-1 text-[11px] font-medium' : 'p-1.5'
      } ${
        isRecording
          ? 'bg-rose-500 text-white border-rose-500'
          : errorTip
          ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 border-rose-300 dark:border-rose-500/30'
          : 'bg-zinc-100/90 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-300 border-zinc-200/80 dark:border-zinc-700 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-300'
      } ${className}`}
    >
      {isTranscribing ? (
        <QuestoLoader size="xs" />
      ) : isRecording ? (
        <Square className={`${iconCls} animate-pulse`} />
      ) : (
        <Mic className={iconCls} />
      )}
      {(label || isRecording) && (
        <span className="tabular-nums">{isTranscribing ? 'Transcribing…' : isRecording ? mmss(elapsed) : label}</span>
      )}
    </button>
  );
};
