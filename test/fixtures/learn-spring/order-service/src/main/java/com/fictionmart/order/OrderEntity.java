package com.fictionmart.order;

import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "orders")
public class OrderEntity {
  public String id;
  public int amountCents;
}