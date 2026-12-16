import { createRouter, createWebHistory } from 'vue-router'
import { clearProviderRequest, providerReturnSession } from '@/composables/providerRequest'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('@/pages/LoginPage.vue') },
    { path: '/register', name: 'register', component: () => import('@/pages/RegisterPage.vue') },
    { path: '/recover', name: 'recover', component: () => import('@/pages/RecoverPage.vue') },
    { path: '/authorize', name: 'authorize', component: () => import('@/pages/AuthorizePage.vue') },
    { path: '/debug', name: 'debug', component: () => import('@/pages/DebugPage.vue') },
    { path: '/error', name: 'error', component: () => import('@/pages/ErrorPage.vue') },
    { path: '/', redirect: '/login' },
  ]
})

router.beforeEach(to => {
  // The error page offers the way back to the request the provider interrupted.
  if (to.name !== 'error' && !providerReturnSession(to)) clearProviderRequest()
})
