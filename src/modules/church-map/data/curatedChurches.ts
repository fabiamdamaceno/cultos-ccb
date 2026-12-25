import { Church } from '../types';

/**
 * As Casas de Oração NÃO ficam mais embutidas no código do site!
 * Agora são carregadas dinamicamente da API (Cloudflare D1 em produção / servidor local no dev)
 * com cache local automático no navegador para abertura instantânea.
 */
export const CURATED_CHURCHES: Church[] = [];

export const BRAZIL_CITY_PRESETS = [
  { label: 'São Paulo · Ipiranga', lat: -23.5986, lng: -46.6056 },
  { label: 'São Paulo · Centro/Brás', lat: -23.5565, lng: -46.6285 },
  { label: 'São Paulo · Vila Mariana', lat: -23.5887, lng: -46.6368 },
  { label: 'São Paulo · Pinheiros', lat: -23.5632, lng: -46.6868 },
  { label: 'Campinas, SP', lat: -22.9056, lng: -47.0608 },
  { label: 'Rio de Janeiro, RJ', lat: -22.9278, lng: -43.2371 },
  { label: 'Belo Horizonte, MG', lat: -19.9218, lng: -43.9511 },
  { label: 'Curitiba, PR', lat: -25.4418, lng: -49.2642 },
  { label: 'Brasília, DF', lat: -15.8152, lng: -47.9012 },
  { label: 'Salvador, BA', lat: -12.9874, lng: -38.4912 },
];
