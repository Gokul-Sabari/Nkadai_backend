import { Router } from 'express';
import { catalogRoutes } from './modules/catalog/routes.js';
import { adminRoutes } from './modules/catalog/admin-routes.js';
import { profileRoutes } from './modules/profiles/routes.js';
import { legacyProfileRoutes } from './modules/profiles/legacy-routes.js';
import { reviewRoutes } from './modules/reviews/routes.js';
import { fusionRoutes } from './modules/fusions/routes.js';
import { accountRoutes } from './modules/accounts/routes.js';
import { orderRoutes } from './modules/orders/routes.js';
import { deliveryRoutes } from './modules/orders/customer-deliveries.js';

export const api = Router();
api.use('/admin', adminRoutes);
api.use(catalogRoutes, profileRoutes, legacyProfileRoutes, reviewRoutes, fusionRoutes, accountRoutes, orderRoutes, deliveryRoutes);
