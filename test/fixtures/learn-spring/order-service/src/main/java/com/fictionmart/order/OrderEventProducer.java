package com.fictionmart.order;

import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

@Service
public class OrderEventProducer {
  private final KafkaTemplate<String, String> kafkaTemplate;

  public OrderEventProducer(KafkaTemplate<String, String> kafkaTemplate) {
    this.kafkaTemplate = kafkaTemplate;
  }

  public void orderCreated(String orderId) {
    kafkaTemplate.send("order.created", orderId);
  }

  public void invoiceRequested(String orderId) {
    kafkaTemplate.send("billing.invoice", orderId);
  }

  public void dynamicTopic(String orderId) {
    kafkaTemplate.send(KafkaTopics.ORDER_CREATED, orderId);
  }

  public void missingConstant(String payload) {
    kafkaTemplate.send(KafkaTopics.MISSING_TOPIC, payload);
  }
}