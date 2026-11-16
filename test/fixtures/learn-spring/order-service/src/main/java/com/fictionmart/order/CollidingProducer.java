package com.fictionmart.order;

import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

@Service
public class CollidingProducer {
  private final KafkaTemplate<String, String> kafkaTemplate;

  public CollidingProducer(KafkaTemplate<String, String> kafkaTemplate) {
    this.kafkaTemplate = kafkaTemplate;
  }

  public void sendBare() {
    kafkaTemplate.send(TOPIC, "x");
  }
}