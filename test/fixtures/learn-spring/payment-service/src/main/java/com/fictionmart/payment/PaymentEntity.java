package com.fictionmart.payment;

import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "payments")
public class PaymentEntity {
  public String id;
}