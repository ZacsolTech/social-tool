import type { CompressSettings } from "./compressCore";
import type { Faq } from "./content";
import { SITE } from "./site";

/** What a landing page pre-selects in the compressor. */
export type CompressPreset = Partial<Pick<CompressSettings, "preset" | "mode" | "target_mb" | "quality">> & { source?: "upload" | "link" };

export type CompressPage = {
  slug: string;
  nav: string;
  title: string;
  h1: string;
  highlight: string;
  description: string;
  intro: string;
  preset: CompressPreset;
  howTo: string[];
  tips: { title: string; body: string }[];
  faqs: Faq[];
};

export const COMPRESS_SLUG = "video-compressor";

const common: Faq[] = [
  {
    q: "Is it free? Is there a watermark?",
    a: `Yes, ${SITE.name} Video Compressor is free with no sign-up and no watermark. A fair daily limit keeps it fast for everyone.`,
  },
  {
    q: "Will my video lose quality?",
    a: "As little as the size allows. For a size limit, the video is compressed in two passes: the first studies every scene, the second spends the space where it shows. If the limit is tight, the picture is made smaller rather than blocky, because a sharp 720p video looks better than a smeared 1080p one. For a platform like Instagram, it keeps full HD and only removes detail your eye can't see.",
  },
  {
    q: "Which formats work?",
    a: "Upload MP4, MOV (iPhone), WebM, MKV, AVI or 3GP up to 1 GB, or paste a TikTok, Instagram, Facebook, X or YouTube link. You get an MP4 (H.264 + AAC) that plays on every phone, computer and app. HDR iPhone videos are converted so colours don't look washed out.",
  },
  {
    q: "What happens to my video?",
    a: "It's used only to compress it and is deleted automatically within 24 hours. It's never shared, listed publicly or used to train AI. The compressed file also leaves out hidden metadata such as the GPS location your phone recorded.",
  },
  {
    q: "What's H.265 (HEVC)?",
    a: "A newer video format that's about a third smaller for the same quality. Every recent iPhone and Android plays it, but some browsers, older computers and Discord's in-app player don't, so H.264 stays the default. Turn H.265 on under More options when you know where the video will be played.",
  },
  {
    q: "How long can my video be?",
    a: "Up to 60 minutes per compression and 1 GB per upload. Use Trim to keep only the part you need. A shorter video also fits a size limit with better quality.",
  },
];

const steps = (first: string, second: string): string[] => [
  first,
  second,
  "Press Compress. See how much smaller it got, play it to check, then download it or share it straight to an app from your phone.",
];

export const COMPRESS_PAGES: CompressPage[] = [
  {
    slug: COMPRESS_SLUG,
    nav: "Video compressor",
    title: "Free Video Compressor: Reduce Video Size Online",
    h1: "Make any video smaller, keep it sharp",
    highlight: "keep it sharp",
    description:
      "Free online video compressor: shrink MP4, MOV and phone videos for WhatsApp, Discord, email or Instagram, or to an exact size. No watermark, no sign-up.",
    intro:
      "Pick where the video is going, WhatsApp, Discord, email, Instagram, TikTok, or type any size in MB. You see the result size before you start, and the compressor does the rest: two-pass encoding, smart resizing, no watermark.",
    preset: { preset: "custom", mode: "quality", quality: "balanced" },
    howTo: steps(
      "Upload your video (MP4, MOV, WebM, MKV) or paste a link to it.",
      "Tap where it's going (WhatsApp, Discord, email, Instagram...) or choose Custom and type a size in MB. The estimated size updates as you choose.",
    ),
    tips: [
      { title: "See the size first", body: "The estimated file size and resolution show before you press Compress, so there are no surprises." },
      { title: "Hits the limit, every time", body: "Size targets are guaranteed: if a file comes out even a little over, it's re-done to fit." },
      { title: "Never worse than the original", body: "Already small enough? You get your original back, untouched, instead of a re-compressed copy." },
    ],
    faqs: [
      { q: "How do I reduce the size of a video for free?", a: "Upload it above, pick where it's going or type a size in MB, and press Compress. Most phone videos come out 60 to 90% smaller and still look the same on a phone screen." },
      ...common,
    ],
  },
  {
    slug: "compress-video-for-whatsapp",
    nav: "For WhatsApp",
    title: "Compress Video for WhatsApp (Under 16 MB), Free",
    h1: "Compress video for WhatsApp, under 16 MB",
    highlight: "under 16 MB",
    description:
      "Make any video small enough for WhatsApp: under 16 MB, plays right in the chat and in Status. Sharper than WhatsApp's own compression. Free, no watermark.",
    intro:
      "WhatsApp squeezes big videos itself, and they come out blurry. Compress it here first: under 16 MB, sized for phone screens, two-pass encoded so it stays sharp. On your phone, share it straight to WhatsApp.",
    preset: { preset: "whatsapp" },
    howTo: steps(
      "Upload the video from your phone or computer, or paste a link to it.",
      "WhatsApp is already picked: under 16 MB, 720p. Trim it if it's long, for a sharper result.",
    ),
    tips: [
      { title: "Sharper than WhatsApp's", body: "WhatsApp compresses in one quick pass. Here it's two passes, so the same size looks clearly better." },
      { title: "Share to WhatsApp", body: "On a phone, tap Share after compressing and pick WhatsApp: no saving to the gallery first." },
      { title: "Long video?", body: "For a long video, trim it to the part that matters: fewer seconds means more quality in 16 MB." },
    ],
    faqs: [
      { q: "What is WhatsApp's video size limit?", a: "WhatsApp sends videos up to 2 GB, but compresses anything big heavily so it looks blurry, and Status videos are kept short. Under 16 MB is the classic safe size: it sends fast on mobile data and plays instantly in the chat." },
      { q: "Why does WhatsApp make my videos blurry?", a: "It re-compresses large videos quickly on your phone to save data. Sending a video that's already well compressed to WhatsApp's size means it has little or nothing left to squeeze, so it stays sharp." },
      ...common,
    ],
  },
  {
    slug: "compress-video-for-discord",
    nav: "For Discord",
    title: "Compress Video for Discord (Under 10 MB), Free",
    h1: "Compress video for Discord, under 10 MB",
    highlight: "under 10 MB",
    description:
      "Shrink clips under Discord's 10 MB free upload limit, no Nitro needed. Gameplay and screen recordings stay readable. Free, no watermark, no sign-up.",
    intro:
      "Discord's free upload limit is 10 MB. Drop your clip in: it's compressed to fit, at the highest resolution and frame rate the size allows, in an MP4 that plays right in the chat.",
    preset: { preset: "discord" },
    howTo: steps(
      "Upload your clip (OBS, ShadowPlay, phone recording) or paste a link.",
      "Discord is already picked: under 10 MB. Trim it to the moment that matters for a sharper result.",
    ),
    tips: [
      { title: "No Nitro needed", body: "Fits the free 10 MB limit. Have Nitro? Choose Custom and type 50 or 500 MB." },
      { title: "Gameplay friendly", body: "Fast motion takes the most space. Trimming to the highlight keeps it crisp." },
      { title: "Plays in the chat", body: "H.264 MP4 plays inline in Discord on desktop, web and mobile. No download needed." },
    ],
    faqs: [
      { q: "What is Discord's file size limit?", a: "10 MB for free accounts. Nitro Basic and Nitro raise it. Pick the Discord preset for 10 MB, or Custom with your own limit." },
      ...common,
    ],
  },
  {
    slug: "compress-video-for-email",
    nav: "For email",
    title: "Compress Video for Email (Gmail & Outlook), Free",
    h1: "Compress a video to send by email",
    highlight: "send by email",
    description:
      "Make a video small enough to attach to an email: under 15 MB, so it fits Gmail, Outlook and Yahoo. Sharp, two-pass encoded. Free, no watermark.",
    intro:
      "Gmail allows 25 MB per email and Outlook 20 MB, and attachments grow by about a third inside the email. Compress your video to under 15 MB and attach it like any file, no Drive link needed.",
    preset: { preset: "email" },
    howTo: steps(
      "Upload the video you want to send.",
      "Email is already picked: under 15 MB, which fits Gmail, Outlook and Yahoo. Trim it if it's long.",
    ),
    tips: [
      { title: "Fits every inbox", body: "Under 15 MB stays under Gmail (25 MB), Outlook (20 MB) and Yahoo (25 MB) even after email encoding." },
      { title: "Plays everywhere", body: "MP4 with H.264 opens on Windows, Mac, iPhone and Android, no app needed." },
      { title: "Need it smaller?", body: "Choose Custom and type 10 MB or less for strict company mail servers." },
    ],
    faqs: [
      { q: "What's the biggest video I can email?", a: "Gmail and Yahoo allow 25 MB per email and Outlook 20 MB. Email encoding adds about a third to attachments, so a video under 15 MB is the safe choice." },
      ...common,
    ],
  },
  {
    slug: "compress-video-for-instagram",
    nav: "For Instagram",
    title: "Compress Video for Instagram Without Losing Quality",
    h1: "Compress for Instagram, keep it crisp",
    highlight: "keep it crisp",
    description:
      "Prepare videos for Instagram Reels, Stories and feed: 1080p H.264 at the bitrate Instagram keeps, so it doesn't blur your upload. Free, no watermark.",
    intro:
      "Upload a huge or 4K video to Instagram and it's crushed on the way in. Send it 1080p at the bitrate Instagram keeps, and its own compression has nothing to ruin. Uploads faster too.",
    preset: { preset: "instagram" },
    howTo: steps(
      "Upload your Reel, Story or feed video.",
      "Instagram is already picked: 1080p, high quality. Choose Best quality for the least compression.",
    ),
    tips: [
      { title: "Why 1080p?", body: "Instagram shows at most 1080 pixels wide. A 4K upload is scaled down by Instagram, more roughly than here." },
      { title: "Faster uploads", body: "A file several times smaller uploads in seconds on mobile data." },
      { title: "Make it vertical too", body: "Landscape video? Use Reframe first to make it 9:16 with the speaker in frame, then compress." },
    ],
    faqs: [
      { q: "Why do my Instagram videos look blurry?", a: "Instagram re-compresses every upload. Very large, 4K or high-frame-rate files get squeezed the hardest. Uploading a clean 1080p file at the bitrate Instagram expects keeps your video looking the way you made it." },
      ...common,
    ],
  },
  {
    slug: "compress-mp4",
    nav: "Compress MP4",
    title: "Compress MP4 Online: Smaller MP4 Files, Free",
    h1: "Compress MP4 files online",
    highlight: "MP4 files",
    description:
      "Compress MP4 (and MOV, WebM, MKV) online for free. Choose best quality, balanced or smallest, or a size in MB. No watermark, no sign-up, no software.",
    intro:
      "Big MP4? Make it smaller in your browser, no software to install. Pick a quality level or a size in MB, see the estimate, and download a smaller MP4 that plays everywhere.",
    preset: { preset: "custom", mode: "quality", quality: "balanced" },
    howTo: steps(
      "Upload your MP4, MOV, WebM or MKV file.",
      "Choose Custom, then a quality level (Best, Balanced, Smallest) or Size and type the MB you need.",
    ),
    tips: [
      { title: "Three quality levels", body: "Best keeps it almost identical, Balanced looks the same on a phone, Smallest saves the most space." },
      { title: "Or an exact size", body: "Switch to Size and type 25, 50 or any MB. The result is guaranteed to fit." },
      { title: "MOV to MP4 too", body: "iPhone MOV and HEVC videos come out as MP4 that Windows and every app can open." },
    ],
    faqs: [
      { q: "How can I compress an MP4 without losing quality?", a: "Choose Custom and Best quality. The video is re-encoded at a high quality setting that removes only detail your eye can't see, usually making phone and camera videos 40 to 70% smaller." },
      ...common,
    ],
  },
  {
    slug: "reduce-video-size",
    nav: "Reduce to any MB",
    title: "Reduce Video Size to Any MB: Exact Size, Free",
    h1: "Reduce video size to exactly the MB you need",
    highlight: "the MB you need",
    description:
      "Reduce video file size to an exact MB: 8, 10, 25, 50 MB or any number. Guaranteed under your limit, as sharp as the size allows. Free, no watermark.",
    intro:
      "A form or app that only takes files under a certain size? Type the limit, see the resolution you'll get, and download a video that's guaranteed to be under it.",
    preset: { preset: "custom", mode: "size", target_mb: 25 },
    howTo: steps(
      "Upload your video, or paste a link to it.",
      "Custom size is already picked. Type the limit in MB (or tap 8, 10, 25, 50). The estimate shows the resolution that fits.",
    ),
    tips: [
      { title: "Guaranteed under", body: "If the encode lands even slightly over, it's redone to fit. You never get a file that gets rejected." },
      { title: "Too small to work?", body: "If a size can't hold the whole video watchably, you're told the smallest size that works, with one tap to use it." },
      { title: "Trim for quality", body: "Only need part of it? Trim first. Fewer seconds in the same MB means a sharper video." },
    ],
    faqs: [
      { q: "How do I compress a video to a specific size?", a: "Upload it, keep Custom → Size, type the size in MB and press Compress. The bitrate is calculated from your video's length, the picture is resized if needed, and the file is checked to be under your limit before you download it." },
      ...common,
    ],
  },
];

export const compressPageBySlug = (slug: string) => COMPRESS_PAGES.find((p) => p.slug === slug);
