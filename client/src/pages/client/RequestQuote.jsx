import { useEffect, useState } from 'react';
import './RequestQuote.css';
import { useNavigate, useSearchParams } from 'react-router'
import api from '../../api/client'

const PATTERN_OPTIONS = ['Straight', 'Diagonal', 'Herringbone', 'Chevron', 'Brick / Offset', 'Other'];
const ROOM_SUGGESTIONS = ['Living room', 'Kitchen', 'Bedroom', 'Bathroom', 'Hallway', 'Basement', 'Stairs'];
const MAX_PHOTOS = 5;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_FEET = 1000;
const MAX_AREA = 100000;
const MAX_BUDGET = 1000000;
const MAX_NOTES = 1000;
const MAX_ROOM_NOTES = 500;

// Today as YYYY-MM-DD in the local time zone (toISOString alone would use UTC).
const localToday = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

// Every rule for the form, one message per field. Room fields are keyed "<room id>.<field>".
function validate({ serviceAddress, preferredDate, preferredDateEnd, budget, notes, rooms }, today) {
  const errors = {};
  const address = serviceAddress.trim();
  if (!address) errors.serviceAddress = 'Service address is required.';
  else if (address.length > 255) errors.serviceAddress = 'Keep the address under 255 characters.';
  else if (!/\d/.test(address) || !/[a-z]{2}/i.test(address)) errors.serviceAddress = 'Enter a street number and street name.';

  if (!preferredDate) errors.preferredDate = 'Pick a preferred installation date.';
  else if (preferredDate < today) errors.preferredDate = 'Pick today or a later date.';
  if (preferredDateEnd) {
    if (!preferredDate) errors.preferredDateEnd = 'Pick a start date first.';
    else if (preferredDateEnd < preferredDate) errors.preferredDateEnd = 'Must be on or after the start date.';
  }

  const amount = Number(budget);
  if (budget === '') errors.budget = 'Enter your budget.';
  else if (!(amount > 0)) errors.budget = 'Enter an amount greater than $0.';
  else if (amount > MAX_BUDGET) errors.budget = `Enter an amount up to $${MAX_BUDGET.toLocaleString('en-US')}.`;

  if (notes.length > MAX_NOTES) errors.notes = `Keep notes under ${MAX_NOTES} characters (now ${notes.length}).`;

  for (const room of rooms) {
    const key = (field) => `${room.id}.${field}`;
    const name = room.roomName.trim();
    if (!name) errors[key('roomName')] = 'Room name is required.';
    else if (name.length > 100) errors[key('roomName')] = 'Keep the room name under 100 characters.';

    if (!room.productId) errors[key('productId')] = 'Choose a flooring product.';

    for (const field of ['length', 'width']) {
      const feet = Number(room[field]);
      if (room[field] !== '' && !(feet > 0 && feet <= MAX_FEET)) errors[key(field)] = `Enter a size from 0.1 to ${MAX_FEET} ft.`;
    }
    // Length and width go together: one without the other can't give an area.
    if (room.length !== '' && room.width === '' && !errors[key('length')]) errors[key('width')] = 'Enter the width too.';
    if (room.width !== '' && room.length === '' && !errors[key('width')]) errors[key('length')] = 'Enter the length too.';

    const area = Number(room.totalArea);
    if (room.totalArea === '') errors[key('totalArea')] = 'Enter the length and width, or the total area.';
    else if (!(area > 0 && area <= MAX_AREA)) errors[key('totalArea')] = `Enter an area from 1 to ${MAX_AREA.toLocaleString('en-US')} sq ft.`;

    const current = room.currentFlooring.trim();
    if (room.removalRequired && !current) errors[key('currentFlooring')] = 'Tell us which floor to remove.';
    else if (current.length > 100) errors[key('currentFlooring')] = 'Keep this under 100 characters.';

    if (room.pattern === 'Other' && !room.notes.trim()) errors[key('notes')] = 'Describe the pattern you want.';
    else if (room.notes.length > MAX_ROOM_NOTES) errors[key('notes')] = `Keep room notes under ${MAX_ROOM_NOTES} characters.`;
  }
  return errors;
}

// Red message under a field, linked to it for screen readers (same as FormField on Register).
const errorId = (name) => `${name}-error`;
function FieldError({ name, message }) {
  return message ? (
    <small id={errorId(name)} className="rq-field-error">
      {message}
    </small>
  ) : null;
}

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
  const [error, setError] = useState(''); // from the server
  const [photoError, setPhotoError] = useState('');
  const [today] = useState(localToday);
  // Same as Register: a field is checked once the client leaves it with something typed in,
  // or for every field after pressing Submit, so the form doesn't start out red.
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const errors = validate({ serviceAddress, preferredDate, preferredDateEnd, budget, notes, rooms }, today);
  // Sum of every room's area (rooms without a valid area yet count as 0).
  const totalArea = rooms.reduce((sum, room) => sum + (Number(room.totalArea) > 0 ? Number(room.totalArea) : 0), 0);
  const errorFor = (name) => (submitted || touched[name] ? errors[name] : undefined);
  const touch = (name) => () => setTouched((prev) => ({ ...prev, [name]: true }));
  // Props for an input: red border and screen-reader link when it has an error, and marks it touched on blur.
  const check = (name) => ({
    className: errorFor(name) ? 'rq-invalid' : undefined,
    'aria-invalid': errorFor(name) ? true : undefined,
    'aria-describedby': errorFor(name) ? errorId(name) : undefined,
    onBlur: (e) => e.target.value && touch(name)(),
  });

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
  const handlePhotos = (input) => {
    const selected = Array.from(input.files);
    let problem = '';
    if (selected.length > MAX_PHOTOS) problem = `You can add up to ${MAX_PHOTOS} photos.`;
    else if (selected.some((f) => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type))) {
      problem = 'Photos must be JPG, PNG or WebP files.';
    } else if (selected.some((f) => f.size > MAX_PHOTO_BYTES)) problem = 'Each photo must be 5 MB or smaller.';
    setPhotoError(problem);
    if (problem) input.value = ''; // clear the bad selection so it isn't sent
    setPhotos(problem ? [] : selected);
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
    setSubmitted(true);

    // Show every error and move to the first one.
    if (Object.keys(errors).length > 0) {
      setTimeout(() => document.querySelector('.rq-invalid')?.focus());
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

        {error && (
          <div role="alert" className="rq-error">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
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
                {...check('serviceAddress')}
              />
              <FieldError name="serviceAddress" message={errorFor('serviceAddress')} />
            </div>

            <div className="rq-row-3">
              <div className="rq-field">
                <label>Preferred installation date</label>
                <input
                  type="date"
                  value={preferredDate}
                  min={today}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  {...check('preferredDate')}
                />
                <FieldError name="preferredDate" message={errorFor('preferredDate')} />
              </div>

              <div className="rq-field">
                <label>To (optional, for a date range)</label>
                <input
                  type="date"
                  value={preferredDateEnd}
                  min={preferredDate || today}
                  onChange={(e) => setPreferredDateEnd(e.target.value)}
                  {...check('preferredDateEnd')}
                />
                <FieldError name="preferredDateEnd" message={errorFor('preferredDateEnd')} />
              </div>

              <div className="rq-field">
                <label>Budget ($)</label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="e.g. 2500"
                  {...check('budget')}
                />
                <FieldError name="budget" message={errorFor('budget')} />
              </div>
            </div>

            <div className="rq-field">
              <label>Notes for Anna (optional)</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Need waterproof flooring because this is a basement. I have two dogs."
                {...check('notes')}
              />
              <FieldError name="notes" message={errorFor('notes')} />
            </div>

            <div className="rq-field">
              <label>Photos of the space (up to 5)</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={(e) => handlePhotos(e.target)}
                className={photoError ? 'rq-invalid' : undefined}
                aria-invalid={photoError ? true : undefined}
                aria-describedby={photoError ? errorId('photos') : undefined}
              />
              <FieldError name="photos" message={photoError} />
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
                      {...check(`${room.id}.roomName`)}
                    />
                    <FieldError name={`${room.id}.roomName`} message={errorFor(`${room.id}.roomName`)} />
                  </div>

                  <div className="rq-field">
                    <label>Flooring product</label>
                    <select
                      value={room.productId}
                      onChange={(e) => updateRoom(room.id, 'productId', e.target.value)}
                      {...check(`${room.id}.productId`)}
                    >
                      <option value="">Select flooring</option>
                      {products.map((product) => (
                        <option key={product.product_id} value={product.product_id}>
                          {product.name} (${Number(product.unit_price).toFixed(2)} / {product.pricing_unit})
                        </option>
                      ))}
                    </select>
                    <FieldError name={`${room.id}.productId`} message={errorFor(`${room.id}.productId`)} />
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
                      {...check(`${room.id}.length`)}
                    />
                    <FieldError name={`${room.id}.length`} message={errorFor(`${room.id}.length`)} />
                  </div>

                  <div className="rq-field">
                    <label>Width (ft)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={room.width}
                      onChange={(e) => updateRoom(room.id, 'width', e.target.value)}
                      {...check(`${room.id}.width`)}
                    />
                    <FieldError name={`${room.id}.width`} message={errorFor(`${room.id}.width`)} />
                  </div>

                  <div className="rq-field">
                    <label>Or total area (sq ft)</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={room.totalArea}
                      onChange={(e) => updateRoom(room.id, 'totalArea', e.target.value)}
                      {...check(`${room.id}.totalArea`)}
                    />
                    <FieldError name={`${room.id}.totalArea`} message={errorFor(`${room.id}.totalArea`)} />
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
                      {...check(`${room.id}.currentFlooring`)}
                    />
                    <FieldError name={`${room.id}.currentFlooring`} message={errorFor(`${room.id}.currentFlooring`)} />
                  </div>

                  <div className="rq-field">
                    <label>Installation pattern</label>
                    <select
                      value={room.pattern}
                      onChange={(e) => {
                        updateRoom(room.id, 'pattern', e.target.value);
                        touch(`${room.id}.notes`)();
                      }}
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
                        onChange={(e) => {
                          updateRoom(room.id, 'removalRequired', e.target.checked);
                          touch(`${room.id}.currentFlooring`)();
                        }}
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
                      placeholder={room.pattern === 'Other' ? 'Describe the pattern you want...' : 'Optional details for Anna...'}
                      {...check(`${room.id}.notes`)}
                    />
                    <FieldError name={`${room.id}.notes`} message={errorFor(`${room.id}.notes`)} />
                  </div>
                </div>
              </div>
            ))}

            <datalist id="room-suggestions">
              {ROOM_SUGGESTIONS.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>

            <div className="rq-rooms-footer">
              <button type="button" className="rq-add-room-btn" onClick={addRoom}>
                + Add another room
              </button>
              {/* Spec: the total requested floor area across all rooms, updated as the client types. */}
              <p className="rq-total-area" aria-live="polite">
                {totalArea > 0 ? (
                  <>
                    Total floor area: <strong>{totalArea.toLocaleString('en-US')} sq ft</strong> across{' '}
                    {rooms.length} room{rooms.length === 1 ? '' : 's'}
                  </>
                ) : (
                  "Enter each room's size to see the total floor area."
                )}
              </p>
            </div>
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