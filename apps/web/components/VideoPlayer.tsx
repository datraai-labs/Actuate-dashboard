"use client";

import { useRef, useEffect, useCallback } from "react";
import { EpisodeOverlays } from "@/lib/api";

interface Props {
  videoSrc: string;
  overlays: EpisodeOverlays | null;
  showHandPose: boolean;
  showBoundingBoxes: boolean;
  onTimeUpdate: (time: number) => void;
  onDurationChange: (duration: number) => void;
  seekTo?: number;
}

// MediaPipe hand skeleton connections (21 keypoints)
const HAND_CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],       // thumb
  [0,5],[5,6],[6,7],[7,8],       // index
  [0,9],[9,10],[10,11],[11,12],  // middle
  [0,13],[13,14],[14,15],[15,16],// ring
  [0,17],[17,18],[18,19],[19,20],// pinky
  [5,9],[9,13],[13,17],          // palm
];

export function VideoPlayer({
  videoSrc,
  overlays,
  showHandPose,
  showBoundingBoxes,
  onTimeUpdate,
  onDurationChange,
  seekTo,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);

  const drawOverlays = useCallback(
    (currentTime: number) => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video || !overlays) return;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Match canvas to video dimensions
      if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
      if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const W = canvas.width;
      const H = canvas.height;

      // ─── Hand Pose ─────────────────────────────────────────────────────────
      if (showHandPose && overlays.handPose.length > 0) {
        // Find closest frame to currentTime
        const frame = overlays.handPose.reduce((prev: typeof overlays.handPose[0], cur: typeof overlays.handPose[0]) =>
          Math.abs(cur.timestamp - currentTime) <
          Math.abs(prev.timestamp - currentTime)
            ? cur
            : prev
        );

        for (const hand of [frame.left, frame.right]) {
          if (!hand) continue;
          const color = hand === frame.right ? "#6172f0" : "#a855f7";

          // Draw connections
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.85;
          for (const [a, b] of HAND_CONNECTIONS) {
            if (!hand[a] || !hand[b]) continue;
            ctx.beginPath();
            ctx.moveTo(hand[a].x * W, hand[a].y * H);
            ctx.lineTo(hand[b].x * W, hand[b].y * H);
            ctx.stroke();
          }

          // Draw keypoints
          ctx.globalAlpha = 1;
          for (const kp of hand) {
            ctx.beginPath();
            ctx.arc(kp.x * W, kp.y * H, 3, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;
      }

      // ─── Bounding Boxes ────────────────────────────────────────────────────
      if (showBoundingBoxes && overlays.objectTracks.length > 0) {
        for (const track of overlays.objectTracks) {
          const frameData = track.frames.reduce(
            (prev: typeof track.frames[0], cur: typeof track.frames[0]) =>
              Math.abs(cur.timestamp - currentTime) <
              Math.abs(prev.timestamp - currentTime)
                ? cur
                : prev,
            track.frames[0]
          );
          if (!frameData) continue;

          const [bx, by, bw, bh] = frameData.bbox;
          const rx = bx * W;
          const ry = by * H;
          const rw = bw * W;
          const rh = bh * H;

          ctx.strokeStyle = "#ec4899";
          ctx.lineWidth = 2;
          ctx.strokeRect(rx, ry, rw, rh);

          // Label
          ctx.fillStyle = "rgba(236,72,153,0.85)";
          ctx.fillRect(rx, ry - 18, Math.min(rw, 120), 18);
          ctx.fillStyle = "white";
          ctx.font = "bold 11px monospace";
          ctx.fillText(
            track.calibrated && track.score != null
              ? `${track.className} ${Math.round(track.score * 100)}% calibrated`
              : `${track.className} detector output`,
            rx + 4,
            ry - 5
          );
        }
      }
    },
    [overlays, showHandPose, showBoundingBoxes]
  );

  // Sync canvas on every animation frame while video plays
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const loop = () => {
      drawOverlays(video.currentTime);
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [drawOverlays]);

  // Seek when seekTo changes
  useEffect(() => {
    if (seekTo !== undefined && videoRef.current) {
      videoRef.current.currentTime = seekTo;
    }
  }, [seekTo]);

  return (
    <div
      className="relative rounded-xl overflow-hidden"
      style={{ background: "#000", aspectRatio: "16/9" }}
    >
      <video
        ref={videoRef}
        src={videoSrc}
        className="w-full h-full object-contain"
        controls
        playsInline
        onTimeUpdate={(e) => onTimeUpdate((e.target as HTMLVideoElement).currentTime)}
        onLoadedMetadata={(e) =>
          onDurationChange((e.target as HTMLVideoElement).duration)
        }
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ mixBlendMode: "normal" }}
      />
    </div>
  );
}
