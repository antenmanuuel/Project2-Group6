import { useEffect, useState } from 'react';
import './RequestQuote.css';
import { useNavigate, useSearchParams } from 'react-router'
import api from '../../api/client'

const PATTERN_OPTIONS = ['Straight', 'Diagonal', 'Herringbone', 'Chevron', 'Brick / Offset', 'Other'];
const ROOM_SUGGESTIONS = ['Living room', 'Kitchen', 'Bedroom', 'Bathroom', 'Hallway', 'Basement', 'Stairs'];
const MAX_PHOTOS = 5;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const createEmptyRoom = () => ({
  id: crypto.randomUUID(),
  roomName: '',
  productId: '',
  length: '',
  width: '',
  totalArea: '',
  currentFlooring: '',
  pattern: 'Straight',
  removalRequired: false,
  notes: '',
});

function RequestQuote() {
  const navigate = useNavigate()
  // Coming from a material's page (?product=ID) picks that floor for the first room.
  const [searchParams] = useSearchParams()
  const onBack = () => navigate('/account')
  // Flooring choices come from Anna's product catalog.
  const [products, setProducts] = useState([])
  useEffect(() => {
    api.get('/products').then(({ data }) => setProducts(data))
  }, [])
  const [serviceAddress, setServiceAddress] = useState('');
  // Start with the client's own address from their account; they can change it.
  useEffect(() => {
    api.get('/client/dashboard').then(({ data }) => {
      const p = data.profile
      if (p?.address) setServiceAddress((current) => current || `${p.address}, ${p.city}, ${p.state} ${p.zip_code}`)
    })
  }, [])
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredDateEnd, setPreferredDateEnd] = useState('');
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState([]);
  const [rooms, setRooms] = useState(() => [{ ...createEmptyRoom(), productId: searchParams.get('product') ?? '' }]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const updateRoom = (id, field, value) => {
    setRooms((prev) =>
      prev.map((room) => {
        if (room.id !== id) return room;
        const updated = { ...room, [field]: value };

        // Auto-calculate total area when length or width changes
        if (field === 'length' || field === 'width') {
          const l = parseFloat(field === 'length' ? value : room.length);
          const w = parseFloat(field === 'width' ? value : room.width);
          if (!isNaN(l) && !isNaN(w) && l > 0 && w > 0) {
            updated.totalArea = (l * w).toFixed(0);
          }
        }
        return updated;
      })
    );
  };

  // Up to 5 photos for the whole project, each a JPG, PNG or WebP of 5 MB or less.
  const handlePhotos = (files) => {
    const selected = Array.from(files);
    if (selected.length > MAX_PHOTOS) return setError(`You can add up to ${MAX_PHOTOS} photos.`);
    if (selected.some((f) => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type))) {
      return setError('Photos must be JPG, PNG or WebP files.');
    }
    if (selected.some((f) => f.size > MAX_PHOTO_BYTES)) return setError('Each photo must be 5 MB or smaller.');
    setError('');
    setPhotos(selected);
  };

  const addRoom = () => {
    setRooms((prev) => [...prev, createEmptyRoom()]);
  };

  const removeRoom = (id) => {
    if (rooms.length === 1) return;
    setRooms((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!serviceAddress.trim()) {
      setError('Please enter a service address.');
      return;
    }

    const invalidRoom = rooms.find((r) => !r.roomName.trim() || !r.productId || !r.totalArea);
    if (invalidRoom) {
      setError('Please fill in Room name, Flooring product, and Total area for every room.');
      return;
    }

    if (preferredDateEnd && (!preferredDate || preferredDateEnd < preferredDate)) {
      setError('The end of the date range must be on or after its start.');
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post('/client/quotes', {
        serviceAddress,
        preferredDate: preferredDate || null,
        preferredDateEnd: preferredDateEnd || null,
        budget: budget ? parseFloat(budget) : null,
        notes,
        // Photos are uploaded separately, once the request exists.
        rooms: rooms.map((room) => ({
          roomName: room.roomName,
          productId: room.productId,
          length: room.length,
          width: room.width,
          totalArea: room.totalArea,
          currentFlooring: room.currentFlooring,
          removalRequired: room.removalRequired,
          pattern: room.pattern,
          notes: room.notes,
        })),
      });
      // Then upload the photos to the new request.
      if (photos.length > 0) {
        const form = new FormData();
        photos.forEach((file) => form.append('photos', file));
        // If this fails the request is still saved; its page then shows no photos.
        await api
          .post(`/client/requests/${data.code}/photos`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
          .catch(() => {});
      }
      navigate(`/account/requests/${data.code}`);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not submit your request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rq-page">
      <div className="rq-container">
        <button type="button" className="rq-back-link" onClick={onBack}>
          ← My dashboard
        </button>

        <h1 className="rq-title">Request a quote</h1>

        {error && <div className="rq-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          {/* Section 1: Project details */}
          <section className="rq-section">
            <h2 className="rq-section-heading">Project details</h2>

            <div className="rq-field">
              <label>Service address</label>
              <input
                type="text"
                value={serviceAddress}
                onChange={(e) => setServiceAddress(e.target.value)}
                placeholder="107 Woodward Ave, Detroit, MI"
              />
            </div>

            <div className="rq-row-3">
              <div className="rq-field">
                <label>Preferred installation date</label>
                <input
                  type="date"
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                />
              </div>

              <div className="rq-field">
                <label>To (optional, for a date range)</label>
                <input
                  type="date"
                  value={preferredDateEnd}
                  min={preferredDate || undefined}
                  onChange={(e) => setPreferredDateEnd(e.target.value)}
                />
              </div>

              <div className="rq-field">
                <label>Budget ($, optional)</label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="e.g. 2500"
                />
              </div>
            </div>

            <div className="rq-field">
              <label>Notes for Anna (optional)</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Need waterproof flooring because this is a basement. I have two dogs."
              />
            </div>

            <div className="rq-field">
              <label>Photos of the space (up to 5)</label>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => handlePhotos(e.target.files)} />
              {photos.length > 0 && (
                <small className="rq-photo-count">
                  {photos.length} photo{photos.length === 1 ? '' : 's'} selected: {photos.map((f) => f.name).join(', ')}
                </small>
              )}
            </div>
          </section>

          {/* Section 2: Rooms & flooring */}
          <section className="rq-section">
            <h2 className="rq-section-heading">Rooms &amp; flooring</h2>

            {rooms.map((room, index) => (
              <div key={room.id} className="rq-room-card">
                <div className="rq-room-badge-row">
                  <span className="rq-room-badge">Room {index + 1}</span>
                  {rooms.length > 1 && (
                    <button
                      type="button"
                      className="rq-remove-room"
                      onClick={() => removeRoom(room.id)}
                    >
                      Remove
                    </button>
                  )}
                </div>

                <div className="rq-row-2">
                  <div className="rq-field">
                    <label>Room name</label>
                    <input
                      type="text"
                      list="room-suggestions"
                      value={room.roomName}
                      onChange={(e) => updateRoom(room.id, 'roomName', e.target.value)}
                      placeholder="Kitchen"
                    />
                  </div>

                  <div className="rq-field">
                    <label>Flooring product</label>
                    <select
                      value={room.productId}
                      onChange={(e) => updateRoom(room.id, 'productId', e.target.value)}
                    >
                      <option value="">Select flooring</option>
                      {products.map((product) => (
                        <option key={product.product_id} value={product.product_id}>
                          {product.name} (${Number(product.unit_price).toFixed(2)} / {product.pricing_unit})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="rq-row-3">
                  <div className="rq-field">
                    <label>Length (ft)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={room.length}
                      onChange={(e) => updateRoom(room.id, 'length', e.target.value)}
                    />
                  </div>

                  <div className="rq-field">
                    <label>Width (ft)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={room.width}
                      onChange={(e) => updateRoom(room.id, 'width', e.target.value)}
                    />
                  </div>

                  <div className="rq-field">
                    <label>Or total area (sq ft)</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={room.totalArea}
                      onChange={(e) => updateRoom(room.id, 'totalArea', e.target.value)}
                    />
                  </div>
                </div>

                <div className="rq-row-2">
                  <div className="rq-field">
                    <label>Current flooring</label>
                    <input
                      type="text"
                      value={room.currentFlooring}
                      onChange={(e) => updateRoom(room.id, 'currentFlooring', e.target.value)}
                      placeholder="Carpet, tile, concrete..."
                    />
                  </div>

                  <div className="rq-field">
                    <label>Installation pattern</label>
                    <select
                      value={room.pattern}
                      onChange={(e) => updateRoom(room.id, 'pattern', e.target.value)}
                    >
                      {PATTERN_OPTIONS.map((pat) => (
                        <option key={pat} value={pat}>
                          {pat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="rq-row-2">
                  <div className="rq-field">
                    <label>Existing floor</label>
                    <label className="rq-check">
                      <input
                        type="checkbox"
                        checked={room.removalRequired}
                        onChange={(e) => updateRoom(room.id, 'removalRequired', e.target.checked)}
                      />
                      Remove the existing floor
                    </label>
                  </div>

                  <div className="rq-field">
                    <label>Notes (stairs, subfloor, furniture)</label>
                    <input
                      type="text"
                      value={room.notes}
                      onChange={(e) => updateRoom(room.id, 'notes', e.target.value)}
                      placeholder="Optional details for Anna..."
                    />
                  </div>
                </div>
              </div>
            ))}

            <datalist id="room-suggestions">
              {ROOM_SUGGESTIONS.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>

            <button type="button" className="rq-add-room-btn" onClick={addRoom}>
              + Add another room
            </button>
          </section>

          <div className="rq-actions">
            <button type="submit" className="rq-submit-btn" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit quote request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default RequestQuote;