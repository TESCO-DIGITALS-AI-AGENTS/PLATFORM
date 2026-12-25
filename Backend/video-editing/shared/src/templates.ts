import type { FormatId } from './timeline';
export interface VideoTemplate { id: string; name: string; description: string; styleId: string; format: FormatId; duration: number; intro: string; endCard: boolean; subtitles: boolean }
const t = (v: VideoTemplate) => v;
/** Text may use {brand} and {tagline}, filled from the Brand Kit. */
export const TEMPLATES: VideoTemplate[] = [
  t({ id: 'fashion-teaser', name: 'Fashion teaser', description: '15 seconds, vertical, beat-matched with a clean brand ending.', styleId: 'fashion_ad', format: 'reel', duration: 15, intro: 'New collection', endCard: true, subtitles: false }),
  t({ id: 'product-launch', name: 'Product launch', description: '20 seconds, square, slow-motion reveal and bold closing card.', styleId: 'product', format: 'post', duration: 20, intro: 'Introducing', endCard: true, subtitles: false }),
  t({ id: 'street-drop', name: 'Streetwear drop', description: '12 seconds, vertical, hard cuts, glitch logo ending.', styleId: 'streetwear', format: 'reel', duration: 12, intro: 'The drop', endCard: true, subtitles: false }),
  t({ id: 'talking-short', name: 'Talking Short', description: '45 seconds, vertical, word-by-word captions.', styleId: 'shorts', format: 'shorts', duration: 45, intro: '', endCard: false, subtitles: true }),
  t({ id: 'cinematic-film', name: 'Cinematic film', description: '60 seconds, widescreen with bars and a title reveal.', styleId: 'cinematic', format: 'youtube', duration: 60, intro: '{brand}', endCard: true, subtitles: false }),
  t({ id: 'travel-recap', name: 'Travel recap', description: '30 seconds, widescreen, speed ramps and warm light.', styleId: 'travel', format: 'youtube', duration: 30, intro: 'The journey', endCard: false, subtitles: false }),
  t({ id: 'company-profile', name: 'Company profile', description: '45 seconds, widescreen, calm pacing with captions.', styleId: 'corporate', format: 'youtube', duration: 45, intro: '{brand}', endCard: true, subtitles: true }),
  t({ id: 'luxury-spot', name: 'Luxury spot', description: '20 seconds, 4:5, gold tones and serif titles.', styleId: 'luxury', format: 'facebook', duration: 20, intro: '{tagline}', endCard: true, subtitles: false }),
  t({ id: 'youtube-video', name: 'YouTube video', description: '3 minutes, widescreen, voice first with captions.', styleId: 'youtube', format: 'youtube', duration: 180, intro: '', endCard: false, subtitles: true }),
  t({ id: 'event-highlights', name: 'Event highlights', description: '45 seconds, widescreen, speed ramps and flashes on the beat.', styleId: 'event', format: 'youtube', duration: 45, intro: 'Highlights', endCard: true, subtitles: false }),
  t({ id: 'brand-introduction', name: 'Brand introduction', description: '20 seconds, widescreen, a build-up to your logo.', styleId: 'brand_intro', format: 'youtube', duration: 20, intro: '{tagline}', endCard: true, subtitles: false }),
  t({ id: 'social-promotion', name: 'Social promotion', description: '15 seconds, square, bold type and snappy cuts.', styleId: 'social_promo', format: 'post', duration: 15, intro: 'Do not miss this', endCard: true, subtitles: false }),
];
