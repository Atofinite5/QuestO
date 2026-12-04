import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { ApiService } from '../../services/api';

interface VoiceMicButtonProps {
  onTranscript: (text: string) => void;
  promptHint?: string;
  className?: string;
  size?: 'xs' | 'sm';
  label?: string;
}

/**
 * Compact voice-to-text transcription button backed by MediaRecorder + Whisper (/api/ai/transcribe).
 * Click once to record, click again to stop and transcribe into the target field.
 */
export const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  onTranscript,
  promptHint,
  className = '',
  size = 'xs',
  label,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [errorTip, setErrorTip] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch { /* ignore */ }
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch { /* ignore */ }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleToggle = async () => {
    setErrorTip(null);
    if (isTranscribing) return;

    if (isRecording) {
      try {
        recognitionRef.current?.stop?.();
      } catch { /* ignore */ }
      recorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    // Prefer native Web Speech API (zero server key / zero 503) when supported in browser
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'en-US';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onresult = (ev: any) => {
          const transcript = Array.from(ev.results || [])
            .map((r: any) => r?.[0]?.transcript || '')
            .join(' ')
            .trim();
          if (transcript) onTranscript(transcript);
        };
        rec.onerror = (ev: any) => {
          setErrorTip(ev?.error === 'not-allowed' ? 'Microphone permission denied.' : `Voice error: ${ev?.error || 'unavailable'}`);
          setIsRecording(false);
        };
        rec.onend = () => {
          setIsRecording(false);
        };
        recognitionRef.current = rec;
        rec.start();
        setIsRecording(true);
        return;
      } catch {
        /* Fallback to MediaRecorder + /api/ai/transcribe */
      }
    }

    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorTip('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) return;

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read recorded audio'));
            reader.readAsDataURL(blob);
          });
          const res = await ApiService.transcribeAudio({
            audioBase64: base64,
            mimeType: blob.type || 'audio/webm',
            fileName: 'voice-input.webm',
            prompt: promptHint,
          });
          if (res.text?.trim()) {
            onTranscript(res.text.trim());
          }
        } catch (err) {
          setErrorTip(err instanceof Error ? err.message : 'Transcription failed');
        } finally {
          setIsTranscribing(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorTip('Microphone permission denied or unavailable.');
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
          ? 'Transcribing audio...'
          : isRecording
          ? 'Click to stop and transcribe'
          : 'Voice dictation (transcribe speech)')
      }
      aria-label={isRecording ? 'Stop recording' : 'Start voice transcription'}
      className={`inline-flex items-center gap-1 rounded-full border transition-all cursor-pointer disabled:opacity-50 ${
        label ? 'px-2.5 py-1 text-[11px] font-medium' : 'p-1.5'
      } ${
        isRecording
          ? 'bg-rose-500 text-white border-rose-500 animate-pulse'
          : errorTip
          ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 border-rose-300 dark:border-rose-500/30'
          : 'bg-zinc-100/90 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-300 border-zinc-200/80 dark:border-zinc-700 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-300'
      } ${className}`}
    >
      {isTranscribing ? (
        <Loader2 className={`${iconCls} animate-spin`} />
      ) : isRecording ? (
        <Square className={iconCls} />
      ) : (
        <Mic className={iconCls} />
      )}
      {label && (
        <span>{isTranscribing ? 'Transcribing...' : isRecording ? 'Stop' : label}</span>
      )}
    </button>
  );
};
