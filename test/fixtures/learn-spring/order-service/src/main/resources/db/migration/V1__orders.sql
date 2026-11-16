CREATE TABLE orders (
  id VARCHAR(32) PRIMARY KEY,
  amount_cents INT NOT NULL,
  CONSTRAINT orders_amount_positive CHECK (amount_cents > 0)
);