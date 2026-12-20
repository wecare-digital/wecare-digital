import presets from './invoicePresets.json';

// Keep historical records intact. Only new selection excludes these Dastavez presets.
export const retiredDastavez = new Set(['fixed-08', 'fixed-10']);
export const newInvoicePresets = presets.filter(item => !retiredDastavez.has(item.id));
