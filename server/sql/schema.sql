-- Table definitions. Don't run this file by hand; run `npm run db:setup` instead,
-- which creates the database named in server/.env and then runs this file inside it.
-- Every statement must be safe to run again (use IF NOT EXISTS).

-- Everyone who signs in: clients register through the website (role defaults to 'client');
-- the admin is created by scripts/setup-db.js.
CREATE TABLE IF NOT EXISTS Client (
  client_id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  first_name    VARCHAR(50)  NOT NULL,
  last_name     VARCHAR(50)  NOT NULL,
  email         VARCHAR(255) NOT NULL,
  -- Address and phone are required on the registration form; the admin row leaves them empty.
  address       VARCHAR(255) NULL,  -- street address
  city          VARCHAR(100) NULL,
  state         VARCHAR(100) NULL,
  zip_code      VARCHAR(10)  NULL,
  country       VARCHAR(100) NULL,
  phone         VARCHAR(20)  NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('client', 'admin') NOT NULL DEFAULT 'client',
  -- New sign-ups start as 'pending' and can't log in until Anna approves them.
  status        ENUM('pending', 'active', 'disabled') NOT NULL DEFAULT 'pending',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_client_email UNIQUE (email)
);

-- Flooring catalog that Anna manages from the Products page.
CREATE TABLE IF NOT EXISTS Product (
  product_id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name             VARCHAR(100)  NOT NULL,
  description      TEXT          NULL,
  category         VARCHAR(50)   NOT NULL,  -- e.g. Hardwood, Vinyl plank, Carpet
  manufacturer     VARCHAR(100)  NOT NULL,  -- brand
  style            VARCHAR(100)  NOT NULL,  -- material / style
  color            VARCHAR(50)   NOT NULL,
  unit_price       DECIMAL(10,2) NOT NULL,
  pricing_unit     VARCHAR(20)   NOT NULL DEFAULT 'sq ft',  -- sq ft, box, piece or roll
  dimensions       VARCHAR(50)   NULL,
  coverage_per_box DECIMAL(8,2)  NULL,      -- square feet one box covers
  image_url        VARCHAR(255)  NULL,      -- photo path, e.g. /api/uploads/products/1716-123.jpg
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT chk_product_price CHECK (unit_price >= 0),
  CONSTRAINT chk_product_coverage CHECK (coverage_per_box IS NULL OR coverage_per_box > 0)
);

-- Client quote requests / projects
CREATE TABLE IF NOT EXISTS QuoteRequest (
  quote_id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id         INT UNSIGNED NOT NULL,
  service_address   VARCHAR(255) NOT NULL,
  preferred_date    DATE NULL,         -- preferred installation date, or the start of a date range
  preferred_date_end DATE NULL,        -- end of the date range (empty for a single date)
  budget            DECIMAL(10, 2) NULL,
  notes             TEXT NULL,         -- the client's notes for the whole project
  -- declined = the client rejected/canceled it; rejected = Anna rejected it (rejection_reason says why)
  status            ENUM('pending_review', 'quote_ready', 'accepted', 'completed', 'declined', 'rejected') NOT NULL DEFAULT 'pending_review',
  quoted_amount     DECIMAL(10, 2) NULL,
  admin_notes       TEXT NULL,
  rejection_reason  TEXT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_quote_client FOREIGN KEY (client_id) REFERENCES Client(client_id) ON DELETE CASCADE,
  CONSTRAINT chk_request_budget CHECK (budget IS NULL OR budget >= 0),
  CONSTRAINT chk_request_quoted CHECK (quoted_amount IS NULL OR quoted_amount >= 0),
  CONSTRAINT chk_request_dates CHECK (preferred_date_end IS NULL OR preferred_date_end >= preferred_date)
);

-- Up to 5 photos per request (the 5 limit is checked by the server)
CREATE TABLE IF NOT EXISTS RequestPhoto (
  photo_id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id          INT UNSIGNED NOT NULL,
  image_url         VARCHAR(255) NOT NULL,  -- e.g. /api/uploads/requests/1716-123.jpg
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_photo_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE
);

-- Rooms included in a quote request
CREATE TABLE IF NOT EXISTS QuoteRoom (
  room_id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id          INT UNSIGNED NOT NULL,
  room_name         VARCHAR(100) NOT NULL,
  product_id        INT UNSIGNED NULL,
  flooring_label    VARCHAR(120) NOT NULL,
  length_ft         DECIMAL(8, 2) NULL,
  width_ft          DECIMAL(8, 2) NULL,
  total_area        DECIMAL(10, 2) NOT NULL,
  current_flooring  VARCHAR(100) NULL,
  removal_required  BOOLEAN NOT NULL DEFAULT FALSE,  -- does the existing floor need to be removed?
  pattern           VARCHAR(50) NOT NULL DEFAULT 'Straight',
  notes             TEXT NULL,
  CONSTRAINT fk_room_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE,
  CONSTRAINT fk_room_product FOREIGN KEY (product_id) REFERENCES Product(product_id) ON DELETE SET NULL,
  CONSTRAINT chk_room_area CHECK (total_area > 0),
  CONSTRAINT chk_room_size CHECK ((length_ft IS NULL OR length_ft > 0) AND (width_ft IS NULL OR width_ft > 0))
);

-- Installation orders created once a quote is accepted
CREATE TABLE IF NOT EXISTS InstallOrder (
  order_id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id          INT UNSIGNED NOT NULL,
  client_id         INT UNSIGNED NOT NULL,
  scheduled_date    DATE NULL,
  status            ENUM('scheduled', 'in_progress', 'completed', 'canceled') NOT NULL DEFAULT 'scheduled',
  used_sqft         DECIMAL(10, 2) NULL,  -- actual material used, entered when Anna marks the job complete
  started_at        TIMESTAMP NULL,       -- actual installation date
  completed_at      TIMESTAMP NULL,       -- project completion date
  completion_notes  TEXT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,  -- when the client accepted the quote
  CONSTRAINT fk_order_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE,
  CONSTRAINT fk_order_client FOREIGN KEY (client_id) REFERENCES Client(client_id) ON DELETE CASCADE,
  CONSTRAINT chk_order_used CHECK (used_sqft IS NULL OR used_sqft >= 0),
  CONSTRAINT chk_order_dates CHECK (completed_at IS NULL OR started_at IS NULL OR completed_at >= started_at)
);

-- Client invoices / bill
CREATE TABLE IF NOT EXISTS Bill (
  bill_id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id          INT UNSIGNED NOT NULL,
  client_id         INT UNSIGNED NOT NULL,
  amount            DECIMAL(10, 2) NOT NULL,
  status            ENUM('unpaid', 'paid', 'disputed') NOT NULL DEFAULT 'unpaid',
  paid_at           TIMESTAMP NULL,
  -- The card used to pay, entered on the Pay bill form. Only the last 4 digits are kept, never the full number or CVV.
  card_name         VARCHAR(100) NULL,
  card_brand        VARCHAR(20)  NULL,
  card_last4        CHAR(4)      NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE,
  CONSTRAINT fk_bill_client FOREIGN KEY (client_id) REFERENCES Client(client_id) ON DELETE CASCADE,
  CONSTRAINT chk_bill_amount CHECK (amount >= 0)
);

CREATE TABLE IF NOT EXISTS BillEvent (
  event_id INT AUTO_INCREMENT PRIMARY KEY,
  bill_id INT UNSIGNED NOT NULL,
  event_type ENUM('issued', 'revised', 'reply', 'disputed', 'paid') NOT NULL,
  version_number INT NULL,
  amount DECIMAL(10, 2) NULL,
  actor_role ENUM('admin', 'client') NOT NULL,
  actor_name VARCHAR(100) NULL,
  note TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_event_bill
    FOREIGN KEY (bill_id) REFERENCES Bill(bill_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_bill_event_amount CHECK (amount IS NULL OR amount >= 0)
);



-- Stores each quote version sent by Admin and each counterproposal/reply by Client
CREATE TABLE IF NOT EXISTS QuoteVersion (
  version_id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id          INT UNSIGNED NOT NULL,
  version_number    INT UNSIGNED NOT NULL DEFAULT 1,
  sender_role       ENUM('admin', 'client') NOT NULL,
  sender_name       VARCHAR(100) NOT NULL,
  note              TEXT NULL,
  estimated_window  VARCHAR(100) NULL,
  -- Extra material for cutting and waste, e.g. 10 means 10%. Only Anna's quotes have one.
  waste_pct         DECIMAL(5, 2) NULL CHECK (waste_pct BETWEEN 0 AND 100),
  total_amount      DECIMAL(10, 2) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_version_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE,
  CONSTRAINT chk_version_total CHECK (total_amount IS NULL OR total_amount >= 0)
);

-- Stores itemized line items for each admin quote version
CREATE TABLE IF NOT EXISTS QuoteLineItem (
  item_id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id        INT UNSIGNED NOT NULL,
  -- What the line is for, so the quote can show material, labor and other costs separately.
  category          ENUM('material', 'removal', 'labor', 'underlayment', 'trim', 'stairs', 'delivery', 'other', 'discount')
                    NOT NULL DEFAULT 'other',
  description       VARCHAR(255) NOT NULL,
  quantity          DECIMAL(10, 2) NULL,  -- e.g. square feet of material
  amount            DECIMAL(10, 2) NOT NULL,  -- discounts are negative, everything else is 0 or more
  CONSTRAINT fk_item_version FOREIGN KEY (version_id) REFERENCES QuoteVersion(version_id) ON DELETE CASCADE,
  CONSTRAINT chk_item_quantity CHECK (quantity IS NULL OR quantity >= 0),
  CONSTRAINT chk_item_amount CHECK ((category = 'discount' AND amount <= 0) OR (category <> 'discount' AND amount >= 0))
);