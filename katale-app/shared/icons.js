/* Line icons shared by all Katale apps (24px grid, currentColor) */
(function(){
const s=d=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
window.KI={
home:s('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
store:s('<path d="M3 9 5 4h14l2 5"/><path d="M3 9c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3"/><path d="M5 12v8h14v-8"/><path d="M10 20v-5h4v5"/>'),
basket:s('<path d="M5 9h14l-1.5 10a2 2 0 0 1-2 1.7h-7A2 2 0 0 1 6.5 19z"/><path d="M9 9 12 3l3 6"/><path d="M9.5 13v4M14.5 13v4"/>'),
orders:s('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
user:s('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
back:s('<path d="M15 5 8 12l7 7"/>'),
next:s('<path d="m9 5 7 7-7 7"/>'),
search:s('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
pin:s('<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>'),
car:s('<path d="M3 16v-4l2.2-5A2 2 0 0 1 7 6h10a2 2 0 0 1 1.8 1l2.2 5v4a1 1 0 0 1-1 1h-1M5 17H4a1 1 0 0 1-1-1M3 12h18"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/><path d="M9.5 17h5"/>'),
bike:s('<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h5l4.5 8M14 9l-2-4H9.5M9 9l3 8h3"/>'),
chart:s('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
check:s('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
clock:s('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
phone:s('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
star:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#f6c437" d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"/></svg>',
plus:s('<path d="M12 5v14M5 12h14"/>'),
scale:s('<path d="M12 3v3M5 21h14M7 21l1-11h8l1 11"/><path d="M4 6h16"/><path d="M4 6l-2 6a3 3 0 0 0 4 0zM20 6l-2 6a3 3 0 0 0 4 0z"/>'),
wallet:s('<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/><path d="M6 6V4h12v2"/>'),
box:s('<path d="m3 7 9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/>'),
bell:s('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>'),
x:s('<path d="M6 6l12 12M18 6 6 18"/>'),
leaf:s('<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19 13 11"/>'),
power:s('<path d="M12 3v8"/><path d="M6.3 7a8 8 0 1 0 11.4 0"/>'),
users:s('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.5 0 4 1.5 4.5 4"/>'),
};
})();
