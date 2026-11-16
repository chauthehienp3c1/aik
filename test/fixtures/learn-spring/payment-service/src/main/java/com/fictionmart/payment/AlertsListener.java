package com.fictionmart.payment;

import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

@Component
public class AlertsListener {
  @RabbitListener(queues = "payment.paid")
  public void onPaid(String payload) {}
}