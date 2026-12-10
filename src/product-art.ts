import type { BaseProduct } from "./model.ts";

const illustrations: Record<BaseProduct, string> = {
  chips: `<path d="M7 6h18l-1.6 4 1.4 14.5-2 2H9l-2-2L8.5 10 7 6Z" fill="#db724e" stroke="#632d32" stroke-width="1.25" stroke-linejoin="round"/>
    <path d="M7.5 5.7h17v3.6h-17zm.3 18h16.4l-.6 3H8.4z" fill="#f3a978"/>
    <path d="M9 10.1q7.3 1.8 14 0l.6 10.7q-8 2.4-15.5 0z" fill="#f8d68d"/>
    <path d="M12.1 17.1c.3-2.2 2.4-3.8 4.7-3.4 2.3.4 3.2 2.5 2.2 4.2s-2.9 2.3-4.9 1.6c-1.4-.5-2.1-1.4-2-2.4Z" fill="#e69a43" stroke="#b86033" stroke-width=".7"/>
    <path d="M14.4 16.4q1.2-1.8 3.1-1.1m-2.9 2.3q1.1.9 2.7.2" fill="none" stroke="#ffe0a4" stroke-width=".8" stroke-linecap="round"/>`,
  sneakers: `<path d="M4.6 19.8q1-1.2 4-2.1l4.4-2.1 2.3-5.8 4.4 1.1 2.4 3.3 4.8 1.3 1.1 6.2-2.5 1.8H7.2l-3.8-1.4z" fill="#d9eae7" stroke="#304753" stroke-width="1.25" stroke-linejoin="round"/>
    <path d="m14.8 10.8 4.5 1.1 2.5 3.4 4.7 1.4.4 2.2h-4.5l-4.8-4.3-4.3.2z" fill="#527e85"/>
    <path d="m16 15 3.1-.6m-2.1 2.2 3.7-.7m-2.6 2.4 4-.8" stroke="#f4fbef" stroke-width="1" stroke-linecap="round"/>
    <path d="M4.6 20.7q2.1.8 5 .8h15.2l3-1 .3 1.4-2.6 1.8H7l-3.6-1.3z" fill="#f7eddb" stroke="#304753" stroke-width=".7" stroke-linejoin="round"/>
    <path d="m7.1 19.2 2.1-.9" stroke="#91aaa4" stroke-width=".8" stroke-linecap="round"/>`,
};

export function productPicture(base: BaseProduct, size = 25): string {
  return `<svg class="product-picture" data-product-picture="${base}" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">${illustrations[base]}</svg>`;
}
