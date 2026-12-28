// Countries to look for competitors, in the order we suggest them within a region.
// Any other country can be typed in.
export const WORLDWIDE = 'Worldwide';
export const REGIONS = {
  Europe: ['Germany', 'France', 'Spain', 'Italy', 'Poland', 'Netherlands', 'Belgium', 'United Kingdom', 'Portugal', 'Greece', 'Romania', 'Hungary', 'Czech Republic', 'Ukraine', 'Denmark'],
  'Middle East and Africa': ['Turkey', 'Egypt', 'Saudi Arabia', 'United Arab Emirates', 'Iran', 'Jordan', 'Morocco', 'Algeria', 'Nigeria', 'Kenya', 'South Africa'],
  Asia: ['China', 'India', 'Pakistan', 'Bangladesh', 'Indonesia', 'Vietnam', 'Thailand', 'Malaysia', 'Philippines', 'Japan', 'South Korea', 'Kazakhstan'],
  Americas: ['United States', 'Canada', 'Mexico', 'Brazil', 'Argentina', 'Colombia', 'Peru', 'Chile'],
  Oceania: ['Australia', 'New Zealand'],
};
export const ALL_COUNTRIES = Object.values(REGIONS).flat();
