import { Route, Routes } from 'react-router'
import AdminLayout from './components/admin/AdminLayout'
import ClientDetail from './pages/admin/ClientDetail'
import Orders from './pages/admin/Orders'
import Clients from './pages/admin/Clients'
import Products from './pages/admin/Products'
import Requests from './pages/admin/Requests'
import Quotes from './pages/admin/Quotes'
import ComingSoon from './pages/admin/ComingSoon'
import Overview from './pages/admin/Overview'
import Home from './pages/Home'
import Login from './pages/Login'
import ProductDetail from './pages/ProductDetail'
import NotFound from './pages/NotFound'
import Register from './pages/Register'
import ClientDashboard from './pages/client/ClientDashboard'
import RequestQuote from './pages/client/RequestQuote'
import RequestDetail from './pages/client/RequestDetail'
import Bills from './pages/admin/Bills'

const adminSections = ['Reports']

function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/materials/:id" element={<ProductDetail />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/account" element={<ClientDashboard />} />
      <Route path="/account/requests/:id" element={<RequestDetail />} />
      <Route path="/request-quote" element={<RequestQuote />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<Overview />} />
        <Route path="requests" element={<Requests />} />
        <Route path="quotes" element={<Quotes />} />
        <Route path="orders" element={<Orders />} />
        <Route path="bills" element={<Bills />} />
        <Route path="clients" element={<Clients />} />
        <Route path="clients/:id" element={<ClientDetail />} />
        <Route path="products" element={<Products />} />
        {adminSections.map((title) => (
          <Route key={title} path={title.toLowerCase()} element={<ComingSoon title={title} />} />
        ))}
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}

export default App