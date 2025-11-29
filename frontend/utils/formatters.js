export function classNames(...classes) {
  return classes.filter(Boolean).join(' ');
}

export function getInitials(given, family) {
  const safeGiven = typeof given === 'string' ? given : '';
  const safeFamily = typeof family === 'string' ? family : '';
  const primary = (safeGiven.trim()[0] || '').toUpperCase();
  const secondary = (safeFamily.trim()[0] || '').toUpperCase();
  const initials = `${primary}${secondary}`.trim();
  return initials || 'PT';
}

export function formatAddress(address) {
  if (!address) {
    return 'Address not available';
  }

  if (typeof address === 'string') {
    return address;
  }

  const { line, city, state, postal_code: postalCode } = address;
  const segments = [];

  if (Array.isArray(line)) {
    segments.push(...line.filter(Boolean));
  } else if (typeof line === 'string' && line.trim()) {
    segments.push(line.trim());
  }

  if (city) segments.push(city);
  const stateZip = [state, postalCode].filter(Boolean).join(' ');
  if (stateZip) segments.push(stateZip.trim());

  return segments.length ? segments.join(', ') : 'Address not available';
}

export function formatPhone(phoneValue) {
  if (!phoneValue || phoneValue === 'No phone') {
    return null;
  }

  const digits = String(phoneValue).replace(/[^\d]/g, '');
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }

  return phoneValue;
}

export function formatRiskTag(tag) {
  if (!tag || tag === 'unknown') {
    return 'Risk unavailable';
  }
  return `${tag.charAt(0).toUpperCase()}${tag.slice(1)} risk`;
}

export const READMISSION_TONES = {
  high: {
    badge: 'bg-red-50 text-red-700 border-red-200',
    text: 'text-red-700',
    dot: 'bg-red-500',
  },
  medium: {
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    text: 'text-amber-700',
    dot: 'bg-amber-500',
  },
  low: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    text: 'text-emerald-700',
    dot: 'bg-emerald-500',
  },
  unknown: {
    badge: 'bg-slate-50 text-slate-600 border-slate-200',
    text: 'text-slate-600',
    dot: 'bg-slate-400',
  }
};

export function getRiskTone(tag) {
  return READMISSION_TONES[tag] || READMISSION_TONES.unknown;
}

export function formatDate(dateString) {
  if (!dateString) return 'N/A';
  try {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'short', 
      day: 'numeric' 
    });
  } catch {
    return 'Invalid date';
  }
}

export function formatDateTime(dateString) {
  if (!dateString) return 'N/A';
  try {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'short', 
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'Invalid date';
  }
}

export function calculateAge(birthDateString) {
  if (!birthDateString) return null;
  try {
    const birthDate = new Date(birthDateString);
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    
    return age;
  } catch {
    return null;
  }
}

