package com.fictionmart.payment;

import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
public class MultiTopicListener {
  @KafkaListener(topics = { "billing.invoice", "catalog.updated" })
  public void onMulti(String payload) {}
}