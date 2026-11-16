package com.fictionmart.payment;

import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
public class OrderPaidListener {
  @KafkaListener(topics = "order.created")
  public void onOrderCreated(String payload) {
    /* charge when order is created */
  }
}