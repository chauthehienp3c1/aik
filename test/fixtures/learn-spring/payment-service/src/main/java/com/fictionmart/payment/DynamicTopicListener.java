package com.fictionmart.payment;

import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
public class DynamicTopicListener {
  @KafkaListener(topics = "${app.dynamic-topic}")
  public void onDynamic(String payload) {}
}