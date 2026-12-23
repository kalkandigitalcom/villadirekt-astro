/// <reference types="astro/client" />
import type { Display } from "./lib/currency.ts";

declare global {
  namespace App {
    interface Locals {
      /** Sunucu çıktısındaki tutarların para birimi ve kur tablosu (Layout ayarlar; yoksa TL). */
      display?: Display;
    }
  }
}
