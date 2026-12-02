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
  CONSTRAINT chk_product_price CHECK (unit_price >= 0)
);

-- Client quote requests / projects
CREATE TABLE IF NOT EXISTS QuoteRequest (
  quote_id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id         INT UNSIGNED NOT NULL,
  service_address   VARCHAR(255) NOT NULL,
  preferred_date    DATE NULL,
  budget            DECIMAL(10, 2) NULL,
  status            ENUM('pending_review', 'quote_ready', 'accepted', 'completed', 'declined') NOT NULL DEFAULT 'pending_review',
  quoted_amount     DECIMAL(10, 2) NULL,
  admin_notes       TEXT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_quote_client FOREIGN KEY (client_id) REFERENCES Client(client_id) ON DELETE CASCADE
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
  pattern           VARCHAR(50) NOT NULL DEFAULT 'Straight',
  notes             TEXT NULL,
  CONSTRAINT fk_room_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE,
  CONSTRAINT fk_room_product FOREIGN KEY (product_id) REFERENCES Product(product_id) ON DELETE SET NULL
);

-- Installation orders created once a quote is accepted
CREATE TABLE IF NOT EXISTS InstallOrder (
  order_id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id          INT UNSIGNED NOT NULL,
  client_id         INT UNSIGNED NOT NULL,
  scheduled_date    DATE NULL,
  status            ENUM('scheduled', 'in_progress', 'completed') NOT NULL DEFAULT 'scheduled',
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_order_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE,
  CONSTRAINT fk_order_client FOREIGN KEY (client_id) REFERENCES Client(client_id) ON DELETE CASCADE
);

-- Client invoices / bill
CREATE TABLE IF NOT EXISTS Bill (
  bill_id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id          INT UNSIGNED NOT NULL,
  client_id         INT UNSIGNED NOT NULL,
  amount            DECIMAL(10, 2) NOT NULL,
  status            ENUM('unpaid', 'paid') NOT NULL DEFAULT 'unpaid',
  paid_at           TIMESTAMP NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE,
  CONSTRAINT fk_bill_client FOREIGN KEY (client_id) REFERENCES Client(client_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS BillEvent (
  event_id INT AUTO_INCREMENT PRIMARY KEY,
  bill_id INT NOT NULL,
  event_type ENUM('issued', 'revised', 'reply', 'disputed', 'paid') NOT NULL,
  version_number INT NULL,
  amount DECIMAL(10, 2) NULL,
  actor_role ENUM('admin', 'client') NOT NULL,
  actor_name VARCHAR(100) NULL,
  note TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bill_event_bill
    FOREIGN KEY (bill_id) REFERENCES Bill(bill_id)
    ON DELETE CASCADE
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
  total_amount      DECIMAL(10, 2) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_version_quote FOREIGN KEY (quote_id) REFERENCES QuoteRequest(quote_id) ON DELETE CASCADE
);

-- Stores itemized line items for each admin quote version
CREATE TABLE IF NOT EXISTS QuoteLineItem (
  item_id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id        INT UNSIGNED NOT NULL,
  description       VARCHAR(255) NOT NULL,
  amount            DECIMAL(10, 2) NOT NULL,
  CONSTRAINT fk_item_version FOREIGN KEY (version_id) REFERENCES QuoteVersion(version_id) ON DELETE CASCADE
);