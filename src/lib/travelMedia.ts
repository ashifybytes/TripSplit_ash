export interface TravelBackdrop {
  id: 'dreamRoad' | 'deskFlatlay' | 'collage' | 'skyline' | 'planeWindow' | 'sunset' | 'starlight' | 'train';
  label: string;
  subtitle: string;
  src: string;
  alt: string;
  fallbackGradient: string;
}

export const DREAM_ROAD_POSTER =
  '/assets/aistudio/The_Road_to_Her_Dreams____d87f40c3.jpg';

export const DESK_FLATLAY_PHOTO =
  '/assets/aistudio/Why_eSIM_Makes_Your_Next_Adventure_Seamless__Stress-Free_____942eb649.jpg';

export const SCRAPBOOK_COLLAGE_PHOTO =
  '/assets/aistudio/download__1__9f38200e.jpg';

export const SKYLINE_FLIGHT_PHOTO =
  '/assets/aistudio/Tokyo_Wallpaper_8a05cbed.jpg';

export const PLANE_WINDOW_PHOTO =
  '/assets/aistudio/download_762493d3.jpg';

export const ROSE_HORIZON_BACKDROP =
  '/assets/aistudio/WhatsApp_Image_2026-12-07_at_3.28.54_PM_c38c040c.jpeg';

export const TRAIN_WINDOW_PHOTO =
  '/assets/aistudio/WhatsApp_Image_2026-12-07_at_3.20.11_PM__1__4e7d0394.jpeg';

export const SUNSET_WAVES_PHOTO =
  '/assets/aistudio/WhatsApp_Image_2026-12-07_at_3.20.11_PM_c5efbae2.jpeg';

export const STARRY_VAN_PHOTO =
  '/assets/aistudio/WhatsApp_Image_2026-12-07_at_3.20.10_PM_9b22b363.jpeg';

export const VINTAGE_MAP_STEAMBOAT =
  '/assets/aistudio/image_c7472842.png';

export const NEW_YORK_SKYLINE_DUSK =
  '/assets/aistudio/image__1__ae12e999.png';

export const VINTAGE_MAP_STAMPS =
  '/assets/aistudio/download__4__7b976bf3.jpg';

export const TRAVEL_COLLAGE_STAMPS =
  '/assets/aistudio/download__3__c62bcc7f.jpg';

export const TRAVEL_BACKDROPS: TravelBackdrop[] = [
  {
    id: 'dreamRoad',
    label: 'Coastal Dream Drive',
    subtitle: 'Malibu sunset highway',
    src: DREAM_ROAD_POSTER,
    alt: 'Pink vintage convertible cruising along a golden-hour coastal highway beneath cotton-candy sunset skies',
    fallbackGradient: 'from-amber-200 via-rose-200 to-stone-200',
  },
  {
    id: 'deskFlatlay',
    label: 'Travel Desk Map',
    subtitle: 'Postcards & route journal',
    src: DESK_FLATLAY_PHOTO,
    alt: 'Travel desk flatlay with serrated vintage postcards, sunglasses, terracotta clock, and route map',
    fallbackGradient: 'from-amber-100 via-teal-100 to-stone-200',
  },
  {
    id: 'collage',
    label: 'Passport Collage',
    subtitle: 'Compass, stamps & luggage',
    src: SCRAPBOOK_COLLAGE_PHOTO,
    alt: 'Vintage travel scrapbook collage with brass compass, postage stamps, hot air balloon, and leather suitcases',
    fallbackGradient: 'from-stone-200 via-amber-100 to-teal-100',
  },
  {
    id: 'skyline',
    label: 'City Flyover',
    subtitle: 'Upward skyline flight',
    src: SKYLINE_FLIGHT_PHOTO,
    alt: 'Bright upward cityscape view framing an airplane crossing crisp blue skies',
    fallbackGradient: 'from-sky-200 via-amber-100 to-stone-200',
  },
  {
    id: 'planeWindow',
    label: 'Sunset Window Seat',
    subtitle: 'Passport & golden clouds',
    src: PLANE_WINDOW_PHOTO,
    alt: 'Airplane window glowing with golden sunset over clouds next to a passport and travel notebook',
    fallbackGradient: 'from-amber-200 via-orange-200 to-stone-300',
  },
  {
    id: 'train',
    label: 'Rail Horizon',
    subtitle: 'Scenic train window',
    src: TRAIN_WINDOW_PHOTO,
    alt: 'Vintage train window framing snow-capped mountain peak and sunlit green fields',
    fallbackGradient: 'from-teal-800 via-sky-900 to-slate-900',
  },
  {
    id: 'sunset',
    label: 'Coastal Sunset',
    subtitle: 'Golden-hour shore',
    src: SUNSET_WAVES_PHOTO,
    alt: 'Fiery coral and amber ocean sunset waves rolling onto the shore',
    fallbackGradient: 'from-orange-500 via-rose-500 to-slate-900',
  },
  {
    id: 'starlight',
    label: 'Starry Van Camp',
    subtitle: 'Midnight road trip',
    src: STARRY_VAN_PHOTO,
    alt: 'Traveler sitting atop a glowing camper van beneath a deep starry night sky',
    fallbackGradient: 'from-slate-950 via-indigo-950 to-amber-900',
  },
];
