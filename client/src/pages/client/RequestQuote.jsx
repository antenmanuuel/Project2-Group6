import { useState } from 'react';
import './RequestQuote.css';
import { Link, Navigate, useLocation, useNavigate } from 'react-router'

const FLOORING_OPTIONS = [
  'Solid hardwood ($7.50 / sq ft)',
  'Engineered wood ($5.25 / sq ft)',
  'Laminate ($2.95 / sq ft)',
  'Luxury vinyl plank ($4.25 / sq ft)',
  'Ceramic tile ($2.75 / sq ft)',
  'Porcelain tile ($3.95 / sq ft)',
  'Carpet ($3.25 / sq ft)',
];

const PATTERN_OPTIONS = ['Straight', 'Diagonal', 'Herringbone', 'Chevron', 'Brick / Offset'];

const createEmptyRoom = () => ({
  id: crypto.randomUUID(),
  roomName: '',
  flooringProduct: '',
  length: '',
  width: '',
  totalArea: '',
  currentFlooring: '',
  pattern: 'Straight',
  notes: '',
  photos: [],
});

function RequestQuote({ user, onBack, onSubmitted }) {
  const [serviceAddress, setServiceAddress] = useState(user?.address || '107 Woodward Ave, Detroit, MI');
  const [preferredDate, setPreferredDate] = useState('');
  const [budget, setBudget] = useState('');
  const [rooms, setRooms] = useState([createEmptyRoom()]);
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

  const handlePhotoUpload = (id, files) => {
    const selected = Array.from(files).slice(0, 5);
    updateRoom(id, 'photos', selected);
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

    const invalidRoom = rooms.find((r) => !r.roomName.trim() || !r.flooringProduct || !r.totalArea);
    if (invalidRoom) {
      setError('Please fill in Room name, Flooring product, and Total area for every room.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        userId: user?.id || 1,
        serviceAddress,
        preferredDate: preferredDate || null,
        budget: budget ? parseFloat(budget) : null,
        rooms: rooms.map(({ id, photos, ...rest }) => ({
          ...rest,
          photoNames: photos.map((f) => f.name),
        })),
      };

      const res = await fetch('http://localhost:5050/api/client/quotes', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      console.log(res)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `Error ${res.status}: Failed to submit quote request`);
      
      
      onSubmitted?.(data);
      onBack?.();
    } catch (err) {
      // Fallback if backend endpoint isn't running yet
      console.warn(err);
      onSubmitted?.({
        id: `R-${Math.floor(1000 + Math.random() * 9000)}`,
        roomName: rooms[0].roomName,
        status: 'Pending review',
      });
      onBack?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rq-page">
      <div className="rq-container">
        <button type="button" className="rq-back-link" onClick={onBack}>
          <Link
            to="/account"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:text-copper"
          >
          ← My dashboard
          </Link>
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

            <div className="rq-row-2">
              <div className="rq-field">
                <label>Preferred installation date</label>
                <input
                  type="date"
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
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
                      value={room.roomName}
                      onChange={(e) => updateRoom(room.id, 'roomName', e.target.value)}
                      placeholder="Kitchen"
                    />
                  </div>

                  <div className="rq-field">
                    <label>Flooring product</label>
                    <select
                      value={room.flooringProduct}
                      onChange={(e) => updateRoom(room.id, 'flooringProduct', e.target.value)}
                    >
                      <option value="">Select flooring</option>
                      {FLOORING_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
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
                    <label>Room photos (up to 5)</label>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => handlePhotoUpload(room.id, e.target.files)}
                    />
                    {room.photos.length > 0 && (
                      <small className="rq-photo-count">
                        {room.photos.length} photo(s) selected
                      </small>
                    )}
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