import { HttpApi } from 'effect/http-api';
import { favoritesApi } from '../logging/http/favorites.api';
import { Ingress } from './middleware';

export const GloupsApi = HttpApi.make('gloups').add(favoritesApi).middleware(Ingress);
