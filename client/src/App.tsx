import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireRole } from './auth/RequireRole';
import AdminLayout from './layouts/AdminLayout';
import CustomerLayout from './layouts/CustomerLayout';
import AuthPage from './pages/AuthPage';
import CartPage from './pages/CartPage';
import MyOrdersPage from './pages/MyOrdersPage';
import NotFound from './pages/NotFound';
import ProductPage from './pages/ProductPage';
import ShopPage from './pages/ShopPage';
import CustomerDetailPage from './pages/admin/CustomerDetailPage';
import CustomersPage from './pages/admin/CustomersPage';
import DashboardPage from './pages/admin/DashboardPage';
import OrdersPage from './pages/admin/OrdersPage';
import ProductsPage from './pages/admin/ProductsPage';
import ReceiptPage from './pages/ReceiptPage';
import DiscountsPage from './pages/admin/DiscountsPage';
import { Suspense, lazy } from 'react';
import AccountPage from './pages/AccountPage';
import WishlistPage from './pages/WishlistPage';

const AnalyticsPage = lazy(() => import('./pages/admin/AnalyticsPage'));

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/shop" replace />} />
      <Route path="/login" element={<AuthPage key="login" mode="login" />} />
      <Route path="/register" element={<AuthPage key="register" mode="register" />} />

      <Route element={<CustomerLayout />}>
        <Route path="/shop" element={<ShopPage />} />
        <Route path="/shop/:id" element={<ProductPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route element={<RequireRole roles={['customer']} />}>
          <Route path="/my-orders" element={<MyOrdersPage />} />
          <Route path="/wishlist" element={<WishlistPage />} />
        </Route>
        <Route element={<RequireRole roles={['customer', 'staff', 'admin']} />}>
          <Route path="/account" element={<AccountPage />} />
        </Route>
      </Route>

      <Route path="/admin" element={<RequireRole roles={['admin', 'staff']} />}>
        <Route element={<AdminLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/:id" element={<CustomerDetailPage />} />
          <Route path="discounts" element={<DiscountsPage />} />
          <Route path="analytics" element={<Suspense fallback={<p className="muted">Loading…</p>}>
                <AnalyticsPage />
              </Suspense>
            }
          />
        </Route>
      </Route>
      <Route element={<RequireRole roles={['customer', 'staff', 'admin']} />}>
        <Route path="/receipt/:id" element={<ReceiptPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}