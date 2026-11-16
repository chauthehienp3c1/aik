package com.fictionmart.order;

import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Service;

@Service
public class RabbitNotifyProducer {
  private final RabbitTemplate rabbitTemplate;

  public RabbitNotifyProducer(RabbitTemplate rabbitTemplate) {
    this.rabbitTemplate = rabbitTemplate;
  }

  public void notifyPaid(String orderId) {
    rabbitTemplate.convertAndSend("payment.paid", orderId);
  }

  public void notifyBinding(String payload) {
    rabbitTemplate.convertAndSend("ops.alerts", "alerts.bound", payload);
  }

  public void notifyOrphan(String payload) {
    rabbitTemplate.convertAndSend("ops.orphan", "orphan.key", payload);
  }
}